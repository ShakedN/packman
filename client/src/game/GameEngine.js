import {
  TILE, TILE_SIZE, COLS, ROWS, COLORS, STATE, DIRECTION,
  DOT_SCORE,
} from './constants';
import {
  POWER_PELLET, TUNNEL_ROW, MAZE_TEMPLATE,
  createMaze, getTile, isWalkableForPlayer, isWalkableForGhost,
  countDots, findTiles, tileCenter,
} from './map';

const POWER_PELLET_SCORE = 50;
const GHOST_BASE_SCORE   = 200;
const FRIGHTENED_MS      = 8000;
const FLASH_START_MS     = 2000; // when frightened ghosts start flashing
const PLAYER_SPEED       = 7.5;  // tiles/sec
const GHOST_SPEED        = 6.0;
const GHOST_FRIGHTENED_SPEED = 3.5;
const GHOST_EATEN_SPEED  = 12;
const SCATTER_MS         = 7000;
const CHASE_MS           = 20000;

const GHOST_MODE = { SCATTER: 'SCATTER', CHASE: 'CHASE', FRIGHTENED: 'FRIGHTENED', EATEN: 'EATEN' };

// Ghost scatter corners
const SCATTER_TARGETS = [
  { col: 25, row: 0  },  // Blinky  (top-right)
  { col: 2,  row: 0  },  // Pinky   (top-left)
  { col: 27, row: 30 },  // Inky    (bottom-right)
  { col: 0,  row: 30 },  // Clyde   (bottom-left)
];

// Ghost house exit path: col 13, walk up to row 11
const HOUSE_EXIT_COL  = 13;
const HOUSE_EXIT_ROW  = 11;
// Inside the house we bounce between these rows
const HOUSE_TOP_ROW   = 12;
const HOUSE_BOT_ROW   = 14;

export default class GameEngine {
  constructor() {
    this.state       = STATE.MENU;
    this.score       = 0;
    this.highScore   = 0;
    this.lives       = 3;
    this.level       = 1;
    this.onGameOver  = null;
    this.onLevelComplete = null;
    this._resetLevel();
  }

  // ─── public API ────────────────────────────────────────────────────────────

  startGame() {
    this.score  = 0;
    this.lives  = 3;
    this.level  = 1;
    this.state  = STATE.PLAYING;
    this._resetLevel();
  }

  setPlayerDirection(dir) {
    if (this.state !== STATE.PLAYING) return;
    this._player.queueDir = dir;
  }

  update(dt) {
    if (this.state !== STATE.PLAYING) return;

    // Mode timer (scatter <-> chase cycling)
    this._modeTimer -= dt;
    if (this._modeTimer <= 0) {
      this._ghostModePhase = (this._ghostModePhase + 1) % 8;
      this._modeTimer = this._ghostModePhase % 2 === 0 ? SCATTER_MS : CHASE_MS;
      for (const g of this._ghosts) {
        if (g.mode !== GHOST_MODE.FRIGHTENED && g.mode !== GHOST_MODE.EATEN) {
          g.mode = this._ghostModePhase % 2 === 0 ? GHOST_MODE.SCATTER : GHOST_MODE.CHASE;
        }
      }
    }

    // Frightened timer
    if (this._frightenedTimer > 0) {
      this._frightenedTimer -= dt;
      if (this._frightenedTimer <= 0) {
        this._frightenedTimer = 0;
        for (const g of this._ghosts) {
          if (g.mode === GHOST_MODE.FRIGHTENED) {
            g.mode = this._ghostModePhase % 2 === 0 ? GHOST_MODE.SCATTER : GHOST_MODE.CHASE;
          }
        }
      }
    }

    // Death animation / respawn
    if (this._deathTimer > 0) {
      this._deathTimer -= dt;
      if (this._deathTimer <= 0) {
        this._deathTimer = 0;
        if (this.lives <= 0) {
          this.state = STATE.GAME_OVER;
          if (this.score > this.highScore) this.highScore = this.score;
          this.onGameOver && this.onGameOver({ score: this.score, level: this.level });
        } else {
          this._respawn();
        }
      }
      return;
    }

    this._updatePlayer(dt);
    for (const g of this._ghosts) this._updateGhost(g, dt);
    this._checkCollisions();
  }

  render(ctx) {
    const { width, height } = ctx.canvas;
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, width, height);

    this._drawMaze(ctx);
    this._drawDots(ctx);
    this._drawGhosts(ctx);
    this._drawPlayer(ctx);

    if (this._deathTimer > 0) this._drawDeathAnimation(ctx);
  }

  // ─── init ──────────────────────────────────────────────────────────────────

  _resetLevel() {
    this._map           = createMaze();
    this._dotsLeft      = countDots(this._map);
    this._frightenedTimer  = 0;
    this._modeTimer     = SCATTER_MS;
    this._ghostModePhase   = 0; // 0,2,4,6 = scatter; 1,3,5,7 = chase
    this._deathTimer    = 0;
    this._ghostEatCount = 0;
    this._initPlayer();
    this._initGhosts();
  }

  _initPlayer() {
    // Always read spawn position from the original template so respawns work correctly.
    // After the first spawn the tiles are replaced with EMPTY in the live map.
    const spawns = findTiles(MAZE_TEMPLATE, TILE.PLAYER_SPAWN);
    const spawn  = spawns[0] ?? { col: 13, row: 21 };
    // Replace any remaining spawn tiles in the live map with empty
    for (const s of spawns) {
      if (this._map[s.row][s.col] === TILE.PLAYER_SPAWN) {
        this._map[s.row][s.col] = TILE.EMPTY;
      }
    }

    this._player = {
      col:      spawn.col,
      row:      spawn.row,
      nextCol:  spawn.col,
      nextRow:  spawn.row,
      progress: 0,
      direction: DIRECTION.NONE,
      queueDir:  DIRECTION.LEFT,
      speed:     PLAYER_SPEED,
      mouthAngle: 0.25, // radians from open (0 = fully closed, π/4 = fully open)
      mouthDir:  1,
    };
  }

  _initGhosts() {
    const names  = ['blinky', 'pinky', 'inky', 'clyde'];
    // Start positions inside ghost house
    const starts = [
      { col: 13, row: 12 },
      { col: 13, row: 13 },
      { col: 12, row: 13 },
      { col: 14, row: 13 },
    ];
    // Release delays (ms)
    const relDelay = [0, 0, 4000, 8000];

    this._ghosts = names.map((name, i) => ({
      name,
      col:          starts[i].col,
      row:          starts[i].row,
      nextCol:      starts[i].col,
      nextRow:      starts[i].row,
      progress:     0,
      direction:    i % 2 === 0 ? DIRECTION.UP : DIRECTION.DOWN,
      mode:         GHOST_MODE.SCATTER,
      speed:        GHOST_SPEED + (this.level - 1) * 0.2,
      color:        COLORS.ghost[i],
      releaseTimer: relDelay[i],
      inHouse:      i > 0,     // only blinky starts outside
      exiting:      false,
      bounceDir:    i % 2 === 0 ? DIRECTION.UP : DIRECTION.DOWN,
      scatterTarget: SCATTER_TARGETS[i],
    }));

    // Place blinky outside the ghost house — row 11 is the horizontal corridor.
    // Go LEFT from col 13; row 10 col 13 is a wall so UP is invalid here.
    const blinky = this._ghosts[0];
    blinky.col       = HOUSE_EXIT_COL;
    blinky.row       = HOUSE_EXIT_ROW;
    blinky.nextCol   = HOUSE_EXIT_COL - 1; // move LEFT along the corridor
    blinky.nextRow   = HOUSE_EXIT_ROW;
    blinky.direction = DIRECTION.LEFT;
    blinky.inHouse   = false;
  }

  _respawn() {
    this._initPlayer();

    const starts     = [
      { col: 13, row: 12 },
      { col: 13, row: 13 },
      { col: 12, row: 13 },
      { col: 14, row: 13 },
    ];
    const relDelays  = [0, 2000, 5000, 8000];

    for (let i = 0; i < this._ghosts.length; i++) {
      const g  = this._ghosts[i];
      const s  = starts[i];
      g.mode        = GHOST_MODE.SCATTER;
      g.releaseTimer = relDelays[i];
      g.col         = s.col; g.row         = s.row;
      g.nextCol     = s.col; g.nextRow     = s.row;
      g.progress    = 0;
      g.inHouse     = true;
      g.exiting     = false;
      g.bounceDir   = i % 2 === 0 ? DIRECTION.UP : DIRECTION.DOWN;
    }

    // Place blinky immediately outside with a valid initial move
    const blinky     = this._ghosts[0];
    blinky.col       = HOUSE_EXIT_COL;
    blinky.row       = HOUSE_EXIT_ROW;
    blinky.nextCol   = HOUSE_EXIT_COL - 1;
    blinky.nextRow   = HOUSE_EXIT_ROW;
    blinky.direction = DIRECTION.LEFT;
    blinky.inHouse   = false;
    blinky.exiting   = false;
    blinky.releaseTimer = 0;
  }

  // ─── player update ─────────────────────────────────────────────────────────

  _updatePlayer(dt) {
    const p = this._player;
    p.progress += p.speed * dt / 1000;

    // Mouth animation
    p.mouthAngle += 0.08 * p.mouthDir;
    if (p.mouthAngle >= 0.35 || p.mouthAngle <= 0) p.mouthDir *= -1;

    if (p.progress >= 1) {
      const overflow = p.progress - 1;

      // Arrive
      p.col = p.nextCol;
      p.row = p.nextRow;
      p.progress = 0;

      // Collect tile
      const tile = this._map[p.row][p.col];
      if (tile === TILE.DOT) {
        this._map[p.row][p.col] = TILE.EMPTY;
        this.score += DOT_SCORE;
        this._dotsLeft--;
      } else if (tile === POWER_PELLET) {
        this._map[p.row][p.col] = TILE.EMPTY;
        this.score += POWER_PELLET_SCORE;
        this._dotsLeft--;
        this._activateFrightened();
      }

      if (this._dotsLeft <= 0) {
        this.state = STATE.LEVEL_COMPLETE;
        this.onLevelComplete && this.onLevelComplete();
        return;
      }

      // Decide next tile
      const nextDir = this._choosePlayerNext(p);
      if (nextDir) {
        p.direction = nextDir.direction;
        p.nextCol   = nextDir.nextCol;
        p.nextRow   = nextDir.nextRow;
        p.progress  = Math.min(overflow, 0.99);
      } else {
        p.nextCol = p.col;
        p.nextRow = p.row;
        p.progress = 0;
      }
    }
  }

  _choosePlayerNext(p) {
    // Try queued direction first, then current direction
    const dirs = [p.queueDir, p.direction].filter(d => d && d !== DIRECTION.NONE);
    for (const dir of dirs) {
      let nc = p.col + dir.x;
      let nr = p.row + dir.y;
      // Tunnel wrap
      if (nr === TUNNEL_ROW) {
        if (nc < 0)    nc = COLS - 1;
        if (nc >= COLS) nc = 0;
      }
      const tile = getTile(this._map, nc, nr);
      if (isWalkableForPlayer(tile)) {
        if (dir === p.queueDir) p.direction = dir; // accept queue
        return { direction: dir, nextCol: nc, nextRow: nr };
      }
    }
    return null;
  }

  // ─── ghost update ──────────────────────────────────────────────────────────

  _updateGhost(g, dt) {
    // Release timer
    if (g.releaseTimer > 0) {
      g.releaseTimer -= dt;
      if (g.releaseTimer <= 0) {
        g.releaseTimer = 0;
        g.exiting = true;
      }
    }

    const speed = g.mode === GHOST_MODE.FRIGHTENED ? GHOST_FRIGHTENED_SPEED
                : g.mode === GHOST_MODE.EATEN      ? GHOST_EATEN_SPEED
                : g.speed;

    g.progress += speed * dt / 1000;

    if (g.progress >= 1) {
      const overflow = g.progress - 1;
      g.col     = g.nextCol;
      g.row     = g.nextRow;
      g.progress = 0;

      // Handle returning eaten ghost: teleport into house, then immediately exit again
      if (g.mode === GHOST_MODE.EATEN && g.col === HOUSE_EXIT_COL && g.row === HOUSE_EXIT_ROW) {
        g.inHouse  = true;
        g.exiting  = true;  // exit right away
        g.col      = HOUSE_EXIT_COL;
        g.row      = 13;    // center of ghost house
        g.nextCol  = g.col;
        g.nextRow  = g.row;
        g.progress = 0;
        g.mode     = this._ghostModePhase % 2 === 0 ? GHOST_MODE.SCATTER : GHOST_MODE.CHASE;
        return;
      }

      const next = this._chooseGhostNext(g);
      g.direction = next.direction;
      g.nextCol   = next.nextCol;
      g.nextRow   = next.nextRow;
      g.progress  = Math.min(overflow, 0.99);
    }
  }

  _chooseGhostNext(g) {
    // Inside house: bounce up/down
    if (g.inHouse && !g.exiting) {
      if (g.row <= HOUSE_TOP_ROW) g.bounceDir = DIRECTION.DOWN;
      if (g.row >= HOUSE_BOT_ROW) g.bounceDir = DIRECTION.UP;
      return { direction: g.bounceDir, nextCol: g.col, nextRow: g.row + g.bounceDir.y };
    }

    // Exiting: move to exit col, then straight up
    if (g.exiting) {
      if (g.col !== HOUSE_EXIT_COL) {
        const dx = HOUSE_EXIT_COL > g.col ? 1 : -1;
        return { direction: { x: dx, y: 0 }, nextCol: g.col + dx, nextRow: g.row };
      }
      if (g.row > HOUSE_EXIT_ROW) {
        if (g.row === HOUSE_EXIT_ROW + 1) g.inHouse = false; // leaving house walls
        return { direction: DIRECTION.UP, nextCol: g.col, nextRow: g.row - 1 };
      }
      // Reached exit row
      g.exiting = false;
      g.inHouse = false;
    }

    // Eaten — head back to ghost house entrance
    if (g.mode === GHOST_MODE.EATEN) {
      return this._ghostTowardTarget(g, { col: HOUSE_EXIT_COL, row: HOUSE_EXIT_ROW }, false);
    }

    // Frightened: random valid direction
    if (g.mode === GHOST_MODE.FRIGHTENED) {
      return this._ghostRandomNext(g);
    }

    // Scatter or Chase
    const target = g.mode === GHOST_MODE.SCATTER
      ? g.scatterTarget
      : this._getChaseTarget(g);
    return this._ghostTowardTarget(g, target, false);
  }

  _getChaseTarget(g) {
    const p = this._player;
    const pCol = p.nextCol;
    const pRow = p.nextRow;

    switch (g.name) {
      case 'blinky':
        return { col: pCol, row: pRow };
      case 'pinky': {
        // 4 tiles ahead of player
        const dir = p.direction || DIRECTION.LEFT;
        return { col: pCol + dir.x * 4, row: pRow + dir.y * 4 };
      }
      case 'inky': {
        // 2 tiles ahead of player, then vector from blinky × 2
        const blinky = this._ghosts[0];
        const dir = p.direction || DIRECTION.LEFT;
        const midCol = pCol + dir.x * 2;
        const midRow = pRow + dir.y * 2;
        return {
          col: midCol + (midCol - blinky.col),
          row: midRow + (midRow - blinky.row),
        };
      }
      case 'clyde': {
        // Chase if far, scatter if close
        const dist = Math.abs(g.col - pCol) + Math.abs(g.row - pRow);
        return dist > 8 ? { col: pCol, row: pRow } : g.scatterTarget;
      }
      default:
        return { col: pCol, row: pRow };
    }
  }

  _ghostTowardTarget(g, target, canReverse) {
    const dirs = [DIRECTION.UP, DIRECTION.LEFT, DIRECTION.DOWN, DIRECTION.RIGHT];
    const reverse = { x: -g.direction.x, y: -g.direction.y };

    let bestDir   = null;
    let bestDist  = Infinity;

    for (const dir of dirs) {
      if (!canReverse && dir.x === reverse.x && dir.y === reverse.y) continue;
      const nc = g.col + dir.x;
      const nr = g.row + dir.y;
      const tile = getTile(this._map, nc, nr);
      const walkable = g.mode === GHOST_MODE.EATEN
        ? isWalkableForGhost(tile, true)
        : isWalkableForGhost(tile, g.inHouse);
      if (!walkable) continue;

      const dist = Math.abs(nc - target.col) + Math.abs(nr - target.row);
      if (dist < bestDist) {
        bestDist  = dist;
        bestDir   = dir;
      }
    }

    if (!bestDir) {
      // No valid direction: reverse if possible
      const nc = g.col + reverse.x;
      const nr = g.row + reverse.y;
      return { direction: reverse, nextCol: nc, nextRow: nr };
    }

    return { direction: bestDir, nextCol: g.col + bestDir.x, nextRow: g.row + bestDir.y };
  }

  _ghostRandomNext(g) {
    const dirs = [DIRECTION.UP, DIRECTION.LEFT, DIRECTION.DOWN, DIRECTION.RIGHT];
    const reverse = { x: -g.direction.x, y: -g.direction.y };
    const valid = dirs.filter(d => {
      if (d.x === reverse.x && d.y === reverse.y) return false;
      const nc = g.col + d.x;
      const nr = g.row + d.y;
      return isWalkableForGhost(getTile(this._map, nc, nr), false);
    });
    const dir = valid.length ? valid[Math.floor(Math.random() * valid.length)] : reverse;
    return { direction: dir, nextCol: g.col + dir.x, nextRow: g.row + dir.y };
  }

  // ─── collisions ────────────────────────────────────────────────────────────

  _checkCollisions() {
    if (this._deathTimer > 0) return;
    const p = this._player;
    for (const g of this._ghosts) {
      if (g.mode === GHOST_MODE.EATEN) continue;

      const sameCur  = g.col === p.col && g.row === p.row;
      const sameNext = g.nextCol === p.nextCol && g.nextRow === p.nextRow;
      // Crossing: player heading where ghost is coming from
      const crossing = g.col === p.nextCol && g.row === p.nextRow
                    && g.nextCol === p.col  && g.nextRow === p.row;

      if (sameCur || sameNext || crossing) {
        if (g.mode === GHOST_MODE.FRIGHTENED) {
          this._eatGhost(g);
        } else if (!g.inHouse && !g.exiting) {
          this._killPlayer();
          return;
        }
      }
    }
  }

  _eatGhost(g) {
    this._ghostEatCount++;
    const bonus = GHOST_BASE_SCORE * Math.pow(2, this._ghostEatCount - 1);
    this.score += bonus;
    g.mode     = GHOST_MODE.EATEN;
    g.direction = DIRECTION.UP;
  }

  _killPlayer() {
    this.lives--;
    this._deathTimer = 1500;
    this._ghostEatCount = 0;
  }

  _activateFrightened() {
    this._frightenedTimer = FRIGHTENED_MS;
    this._ghostEatCount   = 0;
    for (const g of this._ghosts) {
      if (g.mode !== GHOST_MODE.EATEN && !g.inHouse) {
        g.mode = GHOST_MODE.FRIGHTENED;
        // Reverse direction
        g.direction = { x: -g.direction.x, y: -g.direction.y };
        g.nextCol   = g.col + g.direction.x;
        g.nextRow   = g.row + g.direction.y;
      }
    }
  }

  // ─── rendering ─────────────────────────────────────────────────────────────

  _drawMaze(ctx) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (this._map[r][c] === TILE.WALL) {
          ctx.fillStyle = COLORS.wall;
          ctx.fillRect(c * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          // Inner highlight
          ctx.fillStyle = '#2828D0';
          ctx.fillRect(c * TILE_SIZE + 2, r * TILE_SIZE + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        }
      }
    }
  }

  _drawDots(ctx) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this._map[r][c];
        const cx = c * TILE_SIZE + TILE_SIZE / 2;
        const cy = r * TILE_SIZE + TILE_SIZE / 2;

        if (tile === TILE.DOT) {
          ctx.fillStyle = COLORS.dot;
          ctx.beginPath();
          ctx.arc(cx, cy, 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (tile === POWER_PELLET) {
          const pulse = 0.7 + 0.3 * Math.sin(Date.now() / 200);
          ctx.fillStyle = COLORS.dot;
          ctx.globalAlpha = pulse;
          ctx.beginPath();
          ctx.arc(cx, cy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  _getVisualPos(entity) {
    const fc = entity.col * TILE_SIZE + TILE_SIZE / 2;
    const fr = entity.row * TILE_SIZE + TILE_SIZE / 2;

    // Don't interpolate across tunnel wraps
    const dc = Math.abs(entity.nextCol - entity.col);
    const dr = Math.abs(entity.nextRow - entity.row);
    if (dc > 1 || dr > 1) return { x: fc, y: fr };

    const tc = entity.nextCol * TILE_SIZE + TILE_SIZE / 2;
    const tr = entity.nextRow * TILE_SIZE + TILE_SIZE / 2;
    return {
      x: fc + (tc - fc) * entity.progress,
      y: fr + (tr - fr) * entity.progress,
    };
  }

  _drawPlayer(ctx) {
    if (this._deathTimer > 500) return; // hidden during first part of death
    const p   = this._player;
    const pos = this._getVisualPos(p);
    const r   = TILE_SIZE / 2 - 1;

    const dir  = p.direction || DIRECTION.RIGHT;
    const angle = Math.atan2(dir.y, dir.x);
    const open  = p.mouthAngle;

    ctx.fillStyle = COLORS.player;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.arc(pos.x, pos.y, r, angle + open, angle + Math.PI * 2 - open);
    ctx.closePath();
    ctx.fill();
  }

  _drawDeathAnimation(ctx) {
    // Simple shrink
    const p      = this._player;
    const pos    = this._getVisualPos(p);
    const frac   = Math.max(0, this._deathTimer / 1500);
    const r      = (TILE_SIZE / 2 - 1) * frac;
    ctx.fillStyle = COLORS.player;
    ctx.globalAlpha = frac;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  _drawGhosts(ctx) {
    const flash = this._frightenedTimer < FLASH_START_MS
      && Math.floor(Date.now() / 200) % 2 === 0;

    for (const g of this._ghosts) {
      const pos = this._getVisualPos(g);
      this._drawGhost(ctx, g, pos, flash);
    }
  }

  _drawGhost(ctx, g, pos, flash) {
    const r  = TILE_SIZE / 2 - 1;
    const x  = pos.x;
    const y  = pos.y;

    let bodyColor;
    if (g.mode === GHOST_MODE.EATEN) {
      // Eyes only
      this._drawGhostEyes(ctx, x, y, g.direction);
      return;
    }
    if (g.mode === GHOST_MODE.FRIGHTENED) {
      bodyColor = flash ? '#FFFFFF' : '#2121DE';
    } else {
      bodyColor = g.color;
    }

    ctx.fillStyle = bodyColor;

    // Body: semi-circle top + wavy bottom
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI, 0);
    // Wavy bottom (3 bumps)
    const bottom = y + r;
    const w = r * 2 / 3;
    ctx.lineTo(x + r, bottom);
    for (let i = 0; i < 3; i++) {
      const bx = x + r - (i + 0.5) * w;
      ctx.quadraticCurveTo(bx + w / 4, bottom + 4, bx, bottom);
      ctx.quadraticCurveTo(bx - w / 4, bottom - 4, bx - w / 2, bottom);
    }
    ctx.closePath();
    ctx.fill();

    if (g.mode !== GHOST_MODE.FRIGHTENED) {
      this._drawGhostEyes(ctx, x, y, g.direction);
    } else {
      // Simple face on frightened ghost
      ctx.fillStyle = flash ? '#FF0000' : '#FFFFFF';
      // Two dots for eyes
      ctx.beginPath(); ctx.arc(x - 3, y - 2, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 3, y - 2, 2, 0, Math.PI * 2); ctx.fill();
      // Wavy mouth
      ctx.strokeStyle = flash ? '#FF0000' : '#FFFFFF';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 5, y + 3);
      ctx.quadraticCurveTo(x - 3, y + 1, x - 1, y + 3);
      ctx.quadraticCurveTo(x + 1, y + 5, x + 3, y + 3);
      ctx.quadraticCurveTo(x + 5, y + 1, x + 7, y + 3);
      ctx.stroke();
    }
  }

  _drawGhostEyes(ctx, x, y, dir) {
    const eyeRadius    = 3;
    const pupilRadius  = 1.5;
    const dx = (dir?.x ?? 1) * 2;
    const dy = (dir?.y ?? 0) * 2;

    const eyes = [{ ex: x - 4, ey: y - 2 }, { ex: x + 4, ey: y - 2 }];
    for (const { ex, ey } of eyes) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0000FF';
      ctx.beginPath(); ctx.arc(ex + dx, ey + dy, pupilRadius, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Getters used by UI
  get dotsLeft()       { return this._dotsLeft; }
  get frightenedTimer(){ return this._frightenedTimer; }
}

import { useEffect, useRef, useCallback, useState } from 'react';
import GameEngine from '../game/GameEngine';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS, STATE, DIRECTION } from '../game/constants';
import { POWER_PELLET } from '../game/map';

const KEY_MAP = {
  ArrowUp:    DIRECTION.UP,
  ArrowDown:  DIRECTION.DOWN,
  ArrowLeft:  DIRECTION.LEFT,
  ArrowRight: DIRECTION.RIGHT,
  w: DIRECTION.UP,
  s: DIRECTION.DOWN,
  a: DIRECTION.LEFT,
  d: DIRECTION.RIGHT,
  W: DIRECTION.UP,
  S: DIRECTION.DOWN,
  A: DIRECTION.LEFT,
  D: DIRECTION.RIGHT,
};

export default function GameCanvas({ onGameOver, onBack, highScore }) {
  const canvasRef  = useRef(null);
  const engineRef  = useRef(null);
  const rafRef     = useRef(null);
  const lastRef    = useRef(null);
  const pausedRef  = useRef(false);
  const startTime  = useRef(Date.now());

  const [score,  setScore]  = useState(0);
  const [lives,  setLives]  = useState(3);
  const [level,  setLevel]  = useState(1);
  const [paused, setPaused] = useState(false);
  const [frightened, setFrightened] = useState(false);

  // ── bootstrap ──────────────────────────────────────────────────────────────

  useEffect(() => {
    const engine = new GameEngine();
    engineRef.current = engine;

    engine.onGameOver = (result) => {
      cancelAnimationFrame(rafRef.current);
      onGameOver({
        ...result,
        timeSeconds: Math.floor((Date.now() - startTime.current) / 1000),
      });
    };

    engine.onLevelComplete = () => {
      setTimeout(() => {
        engine.level++;
        engine._resetLevel();
        engine.state = STATE.PLAYING;
        setLevel(engine.level);
      }, 2000);
    };

    engine.startGame();
    startTime.current = Date.now();

    // Input
    const onKey = (e) => {
      if (e.key === 'p' || e.key === 'P') {
        pausedRef.current = !pausedRef.current;
        setPaused(pausedRef.current);
        if (!pausedRef.current) {
          lastRef.current = null;
          loop(0);
        }
        return;
      }
      const dir = KEY_MAP[e.key];
      if (dir) {
        e.preventDefault();
        engine.setPlayerDirection(dir);
      }
    };
    window.addEventListener('keydown', onKey);

    // Game loop
    function loop(ts) {
      if (pausedRef.current) return;
      const dt = lastRef.current ? Math.min(ts - lastRef.current, 50) : 16;
      lastRef.current = ts;

      engine.update(dt);

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) engine.render(ctx);

      // Sync react state (throttled)
      setScore(engine.score);
      setLives(engine.lives);
      setFrightened(engine.frightenedTimer > 0);

      if (engine.state === STATE.PLAYING || engine.state === STATE.LEVEL_COMPLETE) {
        rafRef.current = requestAnimationFrame(loop);
      }
    }

    rafRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener('keydown', onKey);
    };
  }, [onGameOver]);

  return (
    <div className="game-wrapper">
      {/* HUD */}
      <div className="hud">
        <span className="hud-score">SCORE {score}</span>
        <span className="hud-hi">BEST {Math.max(score, highScore)}</span>
        <div className="hud-lives">
          {Array.from({ length: Math.max(0, lives) }).map((_, i) => (
            <svg key={i} className="lives-icon" viewBox="0 0 14 14">
              <path
                d="M7 13 L1 6 Q0 3 3 2 Q5 1 7 4 Q9 1 11 2 Q14 3 13 6 Z"
                fill={COLORS.player}
              />
            </svg>
          ))}
        </div>
      </div>

      {/* Canvas */}
      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
        />

        {frightened && (
          <div className="frightened-banner">GHOST FRIGHTENED!</div>
        )}

        {paused && (
          <div className="overlay" style={{ position: 'absolute' }}>
            <div className="overlay-box">
              <h2 style={{ fontSize: '1.2rem', color: '#FFE000' }}>PAUSED</h2>
              <button className="btn" onClick={() => {
                pausedRef.current = false;
                setPaused(false);
                lastRef.current = null;
                requestAnimationFrame(function loop(ts) {
                  if (pausedRef.current) return;
                  const dt = lastRef.current ? Math.min(ts - lastRef.current, 50) : 16;
                  lastRef.current = ts;
                  const engine = engineRef.current;
                  engine.update(dt);
                  const ctx = canvasRef.current?.getContext('2d');
                  if (ctx) engine.render(ctx);
                  setScore(engine.score);
                  setLives(engine.lives);
                  setFrightened(engine.frightenedTimer > 0);
                  if (engine.state === STATE.PLAYING || engine.state === STATE.LEVEL_COMPLETE) {
                    rafRef.current = requestAnimationFrame(loop);
                  }
                });
              }}>RESUME (P)</button>
              <button className="btn secondary" onClick={onBack}>QUIT</button>
            </div>
          </div>
        )}
      </div>

      <div style={{ fontSize: '0.55rem', color: '#333', letterSpacing: 1 }}>
        LEVEL {level} &nbsp;·&nbsp; P = PAUSE
      </div>
    </div>
  );
}

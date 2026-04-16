export const TILE_SIZE = 20;
export const COLS = 28;
export const ROWS = 31;
export const CANVAS_WIDTH = COLS * TILE_SIZE;
export const CANVAS_HEIGHT = ROWS * TILE_SIZE;

export const PLAYER_SPEED = 3;
export const GHOST_BASE_SPEED = 2;
export const GHOST_SPEED_INCREMENT = 0.3;

export const DOT_SCORE = 10;

export const COLORS = {
  wall: '#1919A6',
  dot: '#FFB897',
  player: '#FFFF00',
  background: '#000000',
  ghost: ['#FF0000', '#FFB8FF', '#00FFFF', '#FFB852'],
  ghostEyes: '#FFFFFF',
  ghostPupil: '#0000FF',
  text: '#FFFFFF',
};

export const TILE = {
  EMPTY: 0,
  WALL: 1,
  DOT: 2,
  PLAYER_SPAWN: 3,
  GHOST_SPAWN: 4,
};

export const STATE = {
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  LEVEL_COMPLETE: 'LEVEL_COMPLETE',
  GAME_OVER: 'GAME_OVER',
};

export const DIRECTION = {
  NONE: null,
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

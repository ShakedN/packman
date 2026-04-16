const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'scores.db'));

db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT NOT NULL,
    score INTEGER NOT NULL,
    level INTEGER NOT NULL,
    time_seconds INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  )
`);

const insertScore = db.prepare(
  'INSERT INTO scores (player_name, score, level, time_seconds) VALUES (?, ?, ?, ?)'
);

const getTopScores = db.prepare(
  'SELECT id, player_name, score, level, time_seconds, created_at FROM scores ORDER BY score DESC LIMIT 20'
);

module.exports = { insertScore, getTopScores };

import { useState, useCallback } from 'react';
import GameCanvas from './components/GameCanvas';

const SCREEN = { MENU: 'MENU', PLAYING: 'PLAYING', GAMEOVER: 'GAMEOVER', LEADERBOARD: 'LEADERBOARD' };

export default function App() {
  const [screen, setScreen]   = useState(SCREEN.MENU);
  const [gameResult, setGameResult] = useState(null);
  const [highScore, setHighScore]   = useState(0);

  const handleStart = useCallback(() => setScreen(SCREEN.PLAYING), []);

  const handleGameOver = useCallback(({ score, level, timeSeconds }) => {
    if (score > highScore) setHighScore(score);
    setGameResult({ score, level, timeSeconds });
    setScreen(SCREEN.GAMEOVER);
  }, [highScore]);

  const handleBackToMenu  = useCallback(() => setScreen(SCREEN.MENU), []);
  const handleLeaderboard = useCallback(() => setScreen(SCREEN.LEADERBOARD), []);
  const handlePlayAgain   = useCallback(() => setScreen(SCREEN.PLAYING), []);

  return (
    <div>
      {screen === SCREEN.MENU && (
        <Menu onStart={handleStart} onLeaderboard={handleLeaderboard} highScore={highScore} />
      )}
      {screen === SCREEN.PLAYING && (
        <GameCanvas
          onGameOver={handleGameOver}
          onBack={handleBackToMenu}
          highScore={highScore}
        />
      )}
      {screen === SCREEN.GAMEOVER && (
        <GameOver
          result={gameResult}
          onPlayAgain={handlePlayAgain}
          onMenu={handleBackToMenu}
          onLeaderboard={handleLeaderboard}
        />
      )}
      {screen === SCREEN.LEADERBOARD && (
        <Leaderboard onBack={handleBackToMenu} />
      )}
    </div>
  );
}

// ── Menu ────────────────────────────────────────────────────────────────────

function Menu({ onStart, onLeaderboard, highScore }) {
  return (
    <div className="screen">
      <h1 className="title">PAC-MAN</h1>
      <p className="subtitle">USE ARROW KEYS OR WASD</p>
      {highScore > 0 && (
        <p style={{ fontSize: '0.65rem', color: '#FFB897', letterSpacing: 2 }}>
          BEST: {highScore}
        </p>
      )}
      <button className="btn" onClick={onStart}>START GAME</button>
      <button className="btn secondary" onClick={onLeaderboard}>LEADERBOARD</button>
      <Controls />
    </div>
  );
}

function Controls() {
  return (
    <div style={{ fontSize: '0.55rem', color: '#555', lineHeight: 2, textAlign: 'center', marginTop: 8 }}>
      <div>↑ ↓ ← → / W A S D &nbsp;·&nbsp; MOVE</div>
      <div>P &nbsp;·&nbsp; PAUSE</div>
    </div>
  );
}

// ── Game Over ───────────────────────────────────────────────────────────────

function GameOver({ result, onPlayAgain, onMenu, onLeaderboard }) {
  const [name, setName]       = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await fetch('/api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          player_name:  name.trim().toUpperCase().slice(0, 16),
          score:        result.score,
          level:        result.level,
          time_seconds: result.timeSeconds ?? 0,
        }),
      });
      setSubmitted(true);
    } catch {
      setSubmitted(true); // fail silently
    }
    setSubmitting(false);
  };

  return (
    <div className="overlay">
      <div className="overlay-box">
        <h2 className="overlay-title">GAME OVER</h2>
        <div className="score-display">
          SCORE &nbsp; {result?.score ?? 0}<br />
          LEVEL &nbsp; {result?.level ?? 1}
        </div>

        {!submitted ? (
          <>
            <p style={{ fontSize: '0.6rem', color: '#888', letterSpacing: 1 }}>ENTER YOUR NAME</p>
            <input
              className="name-input"
              maxLength={16}
              placeholder="AAA"
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()}
              autoFocus
            />
            <button className="btn" onClick={handleSubmit} disabled={!name.trim()}>
              {submitting ? 'SAVING…' : 'SAVE SCORE'}
            </button>
            <button className="btn secondary" onClick={onPlayAgain}>SKIP</button>
          </>
        ) : (
          <>
            <p style={{ fontSize: '0.6rem', color: '#4f4', letterSpacing: 1 }}>SCORE SAVED!</p>
            <button className="btn" onClick={onPlayAgain}>PLAY AGAIN</button>
            <button className="btn secondary" onClick={onLeaderboard}>LEADERBOARD</button>
            <button className="btn secondary" onClick={onMenu}>MENU</button>
          </>
        )}
      </div>
    </div>
  );
}

// ── Leaderboard ─────────────────────────────────────────────────────────────

function Leaderboard({ onBack }) {
  const [scores, setScores] = useState(null);
  const [error, setError]   = useState(false);

  useState(() => {
    fetch('/api/scores')
      .then(r => r.json())
      .then(setScores)
      .catch(() => setError(true));
  });

  return (
    <div className="screen">
      <h2 className="title" style={{ fontSize: '1.4rem' }}>HIGH SCORES</h2>

      {!scores && !error && <p className="loading">LOADING…</p>}
      {error && <p className="loading" style={{ color: '#f44' }}>COULD NOT LOAD SCORES</p>}

      {scores && (
        <div className="leaderboard">
          <div className="lb-row">
            <span className="rank">#</span>
            <span className="name">NAME</span>
            <span className="score">SCORE</span>
            <span className="level">LVL</span>
          </div>
          {scores.length === 0 && (
            <p className="loading" style={{ padding: '16px 0' }}>NO SCORES YET</p>
          )}
          {scores.map((s, i) => (
            <div className="lb-row" key={s.id}>
              <span className="rank">{i + 1}</span>
              <span className="name">{s.player_name}</span>
              <span className="score">{s.score}</span>
              <span className="level">{s.level}</span>
            </div>
          ))}
        </div>
      )}

      <button className="btn secondary" onClick={onBack}>BACK</button>
    </div>
  );
}

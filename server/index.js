const express = require('express');
const cors = require('cors');
const { insertScore, getTopScores } = require('./db');

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

app.post('/api/scores', (req, res) => {
  const { player_name, score, level, time_seconds } = req.body;
  if (!player_name || score == null || level == null || time_seconds == null) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const result = insertScore.run(player_name, score, level, time_seconds);
  res.json({ id: result.lastInsertRowid });
});

app.get('/api/scores', (_req, res) => {
  const scores = getTopScores.all();
  res.json(scores);
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

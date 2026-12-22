import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createSimulator } from './simulator.js';
import { scoreOf } from './score.js';
import { loadBalls, saveBall, userStore, predictionStore, chatStore } from './db.js';
import { createAuth } from './auth.js';
import { createPredictions } from './predictions.js';
import { createChat } from './chat.js';
import { createModerator } from './moderation.js';

const sim = createSimulator(Math.random, await loadBalls());
const app = express();
app.use(express.json());

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is missing');
const { router, requireAuth, requireAdmin } = createAuth(userStore, secret);
app.use('/api/auth', router);
const predictions = createPredictions(() => sim.balls, predictionStore, requireAuth);
app.use('/api/matches', predictions.router);

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/matches', (_req, res) => {
  const innings = sim.balls.at(-1)?.innings ?? 1;
  res.json({ matches: [{ id: 'demo', status: 'live', innings, score: scoreOf(sim.balls, innings) }] });
});
app.get('/api/matches/:id/balls', (req, res) => {
  if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
  res.json({ balls: sim.since(Number(req.query.since) || 0) });
});

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const fans = new Set<WebSocket>();

const chat = createChat({
  store: chatStore,
  moderate: createModerator({ apiKey: process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL }),
  broadcast: (msg) => { const m = JSON.stringify(msg); for (const f of fans) if (f.readyState === WebSocket.OPEN) f.send(m); },
  requireAuth,
});
app.use('/api/matches', chat.router);

wss.on('connection', (socket, req) => {
  const url = new URL(req.url ?? '', 'http://localhost');
  if (url.searchParams.get('matchId') !== 'demo') return socket.close(1008, 'Unknown match');
  // Replay then subscribe in the same synchronous block: no ball can slip in between.
  for (const b of sim.since(Number(url.searchParams.get('since')) || 0)) socket.send(JSON.stringify(b));
  fans.add(socket);
  socket.on('close', () => fans.delete(socket));
  socket.on('error', () => fans.delete(socket));
});

// Save first, then show: a ball fans have seen is never lost on restart.
async function publishBall() {
  const ball = sim.prepare();
  await saveBall(ball);
  const prev = sim.balls.at(-1);
  sim.apply(ball);
  const msg = JSON.stringify(ball);
  for (const f of fans) if (f.readyState === WebSocket.OPEN) f.send(msg);
  // Score finished overs in the background so the live feed never waits for it.
  if (prev && prev.innings !== ball.innings) void predictions.settle(prev.innings, prev.over).catch(console.error);
  if (!ball.extra && ball.ball === 6) void predictions.settle(ball.innings, ball.over).catch(console.error);
  return ball;
}

// One ball at a time, so the timer and the admin can't create the same seq.
let queue: Promise<unknown> = Promise.resolve();
function nextBall() {
  const result = queue.then(publishBall);
  queue = result.catch(() => {});
  return result;
}

app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
  res.json({ ball: await nextBall() });
});

async function tick() {
  try {
    await nextBall();
  } catch (err) {
    console.error('Could not save ball, retrying', err);
  }
  setTimeout(tick, 2000);
}
tick();
predictions.settlePending().catch(console.error); // catch up after a restart

server.listen(Number(process.env.PORT) || 4000, () => console.log('Krikbuzz server running'));

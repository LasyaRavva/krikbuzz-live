import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createSimulator } from './simulator.js';
import { scoreOf } from './score.js';
import { loadBalls, prune, saveBall, userStore, predictionStore, chatStore, commentaryStore } from './db.js';
import { createAuth } from './auth.js';
import { createPredictions } from './predictions.js';
import { createChat } from './chat.js';
import { createModerator } from './moderation.js';
import { createLLM } from './ai.js';
import { createMatchAI } from './matchai.js';

const sim = createSimulator(Math.random, await loadBalls());
const app = express();
app.use(express.json());
app.use((req, res, next) => { // Bearer-token API, so any website may call it
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return void res.sendStatus(204);
  next();
});

// Someone is "watching" if a socket is open, or they fetched match data in the last minute.
// (UptimeRobot only calls /api/health, so it does not count.)
let lastSeen = 0;
app.use('/api/matches', (req, _res, next) => { if (req.method === 'GET') lastSeen = Date.now(); next(); });

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is missing');
const { router, requireAuth, requireAdmin } = createAuth(userStore, secret, process.env.ADMIN_EMAIL);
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
  const last = Number(req.query.last) || 0; // ?last=40 gives just the newest 40 balls
  const rows = last ? sim.balls.slice(-last) : sim.since(Number(req.query.since) || 0);
  res.json({ balls: rows.map((b) => ({ ...b, commentary: matchAI.commentaryFor(b.seq) })) });
});

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const fans = new Set<WebSocket>();

const chat = createChat({
  store: chatStore,
  moderate: createModerator({ apiKey: process.env.GROQ_API_KEY, model: process.env.GROQ_MODERATION_MODEL || 'openai/gpt-oss-120b' }),
  broadcast: (msg) => { const m = JSON.stringify(msg); for (const f of fans) if (f.readyState === WebSocket.OPEN) f.send(m); },
  requireAuth,
});
app.use('/api/matches', chat.router);

const matchAI = createMatchAI({
  getBalls: () => sim.balls,
  commentaryLLM: createLLM({ apiKey: process.env.GROQ_API_KEY, model: process.env.GROQ_COMMENTARY_MODEL || 'openai/gpt-oss-20b' }),
  askLLM: createLLM({ apiKey: process.env.GROQ_API_KEY, model: process.env.GROQ_ASK_MODEL || 'openai/gpt-oss-120b' }),
  commentaryPerMin: Number(process.env.COMMENTARY_AI_PER_MIN) || 6,
  commentaryPerDay: Number(process.env.COMMENTARY_AI_PER_DAY) || 60,
  hasViewers: () => fans.size > 0 || Date.now() - lastSeen < 60_000,
  store: commentaryStore,
  broadcast: (msg) => { const m = JSON.stringify(msg); for (const f of fans) if (f.readyState === WebSocket.OPEN) f.send(m); },
  requireAuth,
});
app.use('/api/matches', matchAI.router);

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
  void matchAI.onBall(ball).catch(console.error); // commentary never holds up the live feed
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
    if ((err as Error).message === 'BALL_CONFLICT') { console.error('Another server is writing balls. Exiting.'); process.exit(1); }
    console.error('Could not save ball, retrying', err);
  }
  setTimeout(tick, Number(process.env.BALL_INTERVAL_MS) || 2500);
}
tick();
setInterval(() => prune(20_000).catch(console.error), 3_600_000);
prune(20_000).catch(console.error);
predictions.settlePending().catch(console.error); // catch up after a restart

server.listen(Number(process.env.PORT) || 4000, () => console.log('Krikbuzz server running'));

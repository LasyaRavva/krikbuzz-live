import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createSimulator } from './simulator.js';
import { scoreOf } from './score.js';

const sim = createSimulator();
const app = express();
app.use(express.json());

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

wss.on('connection', (socket, req) => {
  const url = new URL(req.url ?? '', 'http://localhost');
  if (url.searchParams.get('matchId') !== 'demo') return socket.close(1008, 'Unknown match');
  // Replay then subscribe in the same synchronous block: no ball can slip in between.
  for (const b of sim.since(Number(url.searchParams.get('since')) || 0)) socket.send(JSON.stringify(b));
  fans.add(socket);
  socket.on('close', () => fans.delete(socket));
  socket.on('error', () => fans.delete(socket));
});

setInterval(() => {
  const msg = JSON.stringify(sim.bowl());
  for (const f of fans) if (f.readyState === WebSocket.OPEN) f.send(msg);
}, 2000);

server.listen(Number(process.env.PORT) || 4000, () => console.log('Krikbuzz server running'));

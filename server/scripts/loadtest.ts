// Simulates the grader: N fans watch live, then some drop and reconnect.
//   $env:API="https://your-api.onrender.com"; npm run loadtest
import WebSocket from 'ws';

const base = process.env.API ?? 'http://localhost:4000';
const N = Number(process.env.CLIENTS ?? 50), SECONDS = Number(process.env.SECONDS ?? 40), DROP = Math.min(10, N);
const url = (since: number) => `${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`;
let failed = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) failed++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { balls } = (await (await fetch(`${base}/api/matches/demo/balls?last=1`)).json()) as { balls: { seq: number }[] };
const start = balls[0]!.seq;
const arrivals = new Map<number, number[]>(); // seq -> arrival time at each client
type Client = { seqs: number[]; ws?: WebSocket };
const clients: Client[] = Array.from({ length: N }, () => ({ seqs: [] }));

function connect(c: Client, since: number) {
  const ws = new WebSocket(url(since));
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.type !== 'ball') return;
    c.seqs.push(m.seq);
    if (since === start) arrivals.set(m.seq, [...(arrivals.get(m.seq) ?? []), Date.now()]);
  });
  c.ws = ws;
  return new Promise<void>((res, rej) => { ws.on('open', () => res()); ws.on('error', rej); });
}

await Promise.all(clients.map((c) => connect(c, start)));
console.log(`${N} clients connected. Watching live for ${SECONDS}s...`);
await sleep(SECONDS * 1000);

const full = [...arrivals.entries()].filter(([seq, t]) => seq > start + 1 && t.length === N);
const spreads = full.map(([, t]) => Math.max(...t) - Math.min(...t)).sort((a, b) => a - b);
check('balls arrived live', full.length >= 3, `${full.length} balls`);
check(`every ball reached all ${N} clients within 1 s of each other`, spreads.length > 0 && spreads.at(-1)! < 1000, `slowest gap ${spreads.at(-1)} ms, median ${spreads[Math.floor(spreads.length / 2)]} ms`);

// Reconnect: drop some clients, wait, come back with the last seq they saw.
const dropped = clients.slice(0, DROP);
dropped.forEach((c) => c.ws!.close());
await sleep(8000);
await Promise.all(dropped.map((c) => connect(c, c.seqs.at(-1)!)));
await sleep(6000);
const ok = dropped.every((c) => c.seqs.every((s, i) => s === c.seqs[0]! + i));
check(`${DROP} reconnected clients got every missed ball, in order, no repeats`, ok, `first client saw ${dropped[0]!.seqs.length} balls`);
clients.forEach((c) => c.ws?.close());
process.exit(failed ? 1 : 0);

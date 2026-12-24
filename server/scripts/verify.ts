// Checks the live match with a SEPARATE, simple calculation (does not use score.ts).
// Run while the server is up:  npm run verify
const base = process.env.API ?? 'http://localhost:4000';
type B = { seq: number; innings: number; over: number; runs: number; extra: string | null; wicket: boolean; score?: { runs: number; wickets: number; overs: string; runRate: number } };
const { balls } = (await (await fetch(`${base}/api/matches/demo/balls?since=0`)).json()) as { balls: B[] };

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) failed++; };

check('balls exist', balls.length > 0, `${balls.length} balls`);
check('seq goes up by exactly 1 each ball (no gaps or repeats)', balls.every((b, i) => b.seq === balls[0]!.seq + i));

const last = balls.at(-1)!;
let runs = 0, wickets = 0, legal = 0;
for (const b of balls.filter((x) => x.innings === last.innings)) {
  runs += b.runs;                 // runs off the bat
  if (b.extra) runs += 1;         // wide or no-ball: 1 extra run
  else legal++;                   // only normal balls count towards the over
  if (b.wicket) wickets++;
}
const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
const rr = legal ? Number(((runs * 6) / legal).toFixed(2)) : 0;
console.log(`\nInnings ${last.innings}: my own count = ${runs}/${wickets} in ${overs} overs, run rate ${rr}`);
if (last.score) {
  check('runs match', last.score.runs === runs, `server ${last.score.runs} vs mine ${runs}`);
  check('wickets match', last.score.wickets === wickets, `server ${last.score.wickets} vs mine ${wickets}`);
  check('overs match', last.score.overs === overs, `server ${last.score.overs} vs mine ${overs}`);
  check('run rate matches', last.score.runRate === rr, `server ${last.score.runRate} vs mine ${rr}`);
}

const perOver = new Map<string, number>();
for (const b of balls) perOver.set(`${b.innings}-${b.over}`, (perOver.get(`${b.innings}-${b.over}`) ?? 0) + (b.extra ? 0 : 1));
const lastOverOf = new Map<number, number>();
for (const b of balls) lastOverOf.set(b.innings, Math.max(lastOverOf.get(b.innings) ?? 0, b.over));
const tooMany = [...perOver.entries()].filter(([, n]) => n > 6).map(([k]) => k);
const firstKey = `${balls[0]!.innings}-${balls[0]!.over}`; // oldest over may be cut by the 5000 ball window
const tooFew = [...perOver.entries()].filter(([k, n]) => { const [i, o] = k.split('-').map(Number); return n < 6 && o !== lastOverOf.get(i!) && k !== firstKey; }).map(([k]) => k);
check('no over has more than 6 legal balls', !tooMany.length, tooMany.slice(0, 5).join(', '));
check('every over except the last of an innings has exactly 6 legal balls', !tooFew.length, tooFew.slice(0, 5).join(', '));
check('no innings has more than 10 wickets', ![...new Set(balls.map((b) => b.innings))].some((i) => balls.filter((b) => b.innings === i && b.wicket).length > 10));
process.exit(failed ? 1 : 0);

import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Auth } from '../auth';
import type { MatchState } from '../useMatch';
import { NeedLogin } from '../ui';

type Row = { userId: string; name: string; points: number; predictions: number };
const BUCKETS = [{ v: '0-5', hint: 'A quiet over' }, { v: '6-10', hint: 'A normal over' }, { v: '11+', hint: 'A big over' }];

function Board({ me }: { me?: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const load = () => api<{ leaderboard: Row[] }>('/api/matches/demo/leaderboard').then((r) => { setRows(r.leaderboard); setErr(false); }).catch(() => setErr(true));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <section className="card" aria-labelledby="lb">
      <h2 id="lb">Leaderboard</h2>
      {err && <p role="alert" className="err">Could not load the leaderboard. Retrying…</p>}
      {!rows && !err && <p className="empty">Loading…</p>}
      {rows && !rows.length && <p className="empty">No predictions yet. Be the first!</p>}
      {!!rows?.length && (
        <table>
          <thead><tr><th>#</th><th>Fan</th><th>Points</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={r.userId} className={r.userId === me ? 'me' : ''}><td>{i + 1}</td><td>{r.name}{r.userId === me ? ' (you)' : ''}</td><td>{r.points}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}

export default function Predict({ m, auth }: { m: MatchState; auth: Auth | null }) {
  const last = m.balls.at(-1);
  const next = !last ? { innings: 1, over: 1 } : last.over < 20 ? { innings: last.innings, over: last.over + 1 } : { innings: last.innings + 1, over: 1 };
  const [picked, setPicked] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { setMsg(''); }, [next.innings, next.over]); // an old message must not describe a new over
  const label = last && next.over === 1 && next.innings !== last.innings ? 'Predict the first over of the next innings' : `Predict over ${next.over}`;
  async function pick(bucket: string) {
    try { await api('/api/matches/demo/predictions', auth!.token, { ...next, bucket }); setPicked(`${next.innings}-${next.over}-${bucket}`); setMsg(`Locked in: ${bucket} runs in over ${next.over}.`); }
    catch (e) { setMsg((e as Error).message); }
  }
  return (
    <>
      <h1>Predict the next over</h1>
      {auth ? (
        <section className="card" aria-labelledby="pn">
          <h2 id="pn">{label}: how many runs?</h2>
          <p>Pick one. It locks when the over starts, and you get one guess per over.</p>
          <div className="buckets">
            {BUCKETS.map((b) => (
              <button key={b.v} className="bucket" aria-pressed={picked === `${next.innings}-${next.over}-${b.v}`} onClick={() => pick(b.v)}>
                <strong>{b.v}</strong><span>{b.hint}</span>
              </button>
            ))}
          </div>
          <p role="status" className="status">{msg}</p>
          <p className="muted">Scoring: 10 points for the right range, 3 for the range next to it.</p>
        </section>
      ) : <NeedLogin why="Sign in to make predictions and climb the leaderboard." />}
      <Board me={auth?.user.id} />
    </>
  );
}

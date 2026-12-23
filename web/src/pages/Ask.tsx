import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Auth } from '../auth';
import { NeedLogin } from '../ui';

const IDEAS = ['Who is the top scorer?', 'Who has the most wickets?', 'What is the score?', 'Who has hit the most sixes?'];

export default function Ask({ auth }: { auth: Auth | null }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ q: string; a: string }[]>([]);
  async function ask(question: string) {
    setBusy(true); setQ('');
    let a: string;
    try { a = (await api<{ answer: string }>('/api/matches/demo/ask', auth!.token, { question })).answer; } catch (e) { a = (e as Error).message; }
    setHistory((h) => [{ q: question, a }, ...h]);
    setBusy(false);
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim()) ask(q.trim()); };
  return (
    <>
      <h1>Ask the match</h1>
      <p className="muted">Answers come only from this match's recorded balls. If the data can't answer, it says so.</p>
      {auth ? (
        <>
          <form onSubmit={submit} className="composer">
            <label className="grow">Your question<input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} required /></label>
            <button className="btn" disabled={busy}>{busy ? 'Thinking…' : 'Ask'}</button>
          </form>
          <div className="chips" aria-label="Example questions">
            {IDEAS.map((s) => <button key={s} className="chip" disabled={busy} onClick={() => ask(s)}>{s}</button>)}
          </div>
          <div role="status" aria-live="polite">
            {!history.length && <p className="empty">Try one of the questions above.</p>}
            {history.map((h, i) => <article key={i} className="card qa"><p className="q">{h.q}</p><p>{h.a}</p></article>)}
          </div>
        </>
      ) : <NeedLogin why="Sign in to ask questions about the match." />}
    </>
  );
}

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Auth } from '../auth';
import type { MatchState } from '../useMatch';
import { NeedLogin } from '../ui';

export default function Chat({ m, auth }: { m: MatchState; auth: Auth | null }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [m.chat.length]);
  async function send(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await api('/api/matches/demo/chat', auth!.token, { text }); setText(''); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <h1>Fan chat</h1>
      <div className="card chat" role="log" aria-live="polite" aria-label="Fan chat messages">
        {!m.chat.length && <p className="empty">No messages yet. Say something!</p>}
        {m.chat.map((c) => (
          <p key={c.id} className={`bubble ${c.userId === auth?.user.id ? 'mine' : ''}`}><strong>{c.name}</strong>{c.text}</p>
        ))}
        <div ref={end} />
      </div>
      {auth ? (
        <form onSubmit={send} className="composer">
          <label className="grow">Message
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} required aria-describedby="cerr" />
          </label>
          <button className="btn" disabled={busy}>Send</button>
          <p id="cerr" role="alert" className="err full">{err}</p>
        </form>
      ) : <NeedLogin why="Sign in to join the chat. Please keep it friendly." />}
    </>
  );
}

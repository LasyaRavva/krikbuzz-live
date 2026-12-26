import { useEffect, useState } from 'react';
import { api, wsUrl } from './api';

export interface Score { runs: number; wickets: number; overs: string; runRate: number }
export interface Ball {
  seq: number; innings: number; over: number; ball: number; batter: string; bowler: string;
  runs: number; extra: 'wide' | 'noball' | null; wicket: boolean; score?: Score; commentary?: string | null;
}
export interface ChatMsg { id: string; userId: string; name: string; text: string }
export type MatchState = ReturnType<typeof useMatch>;
export type Status = 'loading' | 'live' | 'reconnecting';

export function useMatch() {
  const [balls, setBalls] = useState<Ball[]>([]);
  const [score, setScore] = useState<Score | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let ws: WebSocket | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0, tries = 0, stopped = false, lastMsg = Date.now();

    const add = (b: Ball) => {
      if (b.seq <= last) return; // already have it
      last = b.seq;
      setBalls((p) => [...p, b].slice(-40));
      if (b.score) setScore(b.score);
      if (b.commentary) setNotes((n) => ({ ...n, [b.seq]: b.commentary! }));
    };

    // After a drop we reconnect with our last seq, so the server replays every missed ball first.
    const connect = () => {
      ws = new WebSocket(wsUrl(`matchId=demo&since=${last}`));
      ws.onopen = () => { tries = 0; lastMsg = Date.now(); setStatus('live'); };
      ws.onmessage = (e) => {
        lastMsg = Date.now();
        const m = JSON.parse(e.data);
        if (m.type === 'ball') add(m);
        else if (m.type === 'commentary') setNotes((n) => ({ ...n, [m.seq]: m.text }));
        else if (m.type === 'chat') setChat((c) => [...c, m].slice(-50));
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus('reconnecting');
        timer = setTimeout(connect, Math.min(1000 * 2 ** tries++, 8000));
      };
    };

    const init = async () => {
      try {
        const [m, r, c] = await Promise.all([
          api<{ matches: { score: Score }[] }>('/api/matches'),
          api<{ balls: Ball[] }>('/api/matches/demo/balls?last=40'),
          api<{ messages: ChatMsg[] }>('/api/matches/demo/chat'),
        ]);
        setScore(m.matches[0]?.score ?? null);
        r.balls.forEach(add);
        setChat(c.messages);
        setError('');
        connect(); // only after we know our last seq, so the replay stays small
      } catch (e) {
        setError((e as Error).message);
        timer = setTimeout(init, 3000);
      }
    };
    // A dropped network does not always close a WebSocket quickly. If nothing arrives for 12 s
    // (a ball comes every ~2.5 s) or the browser says it is back online, start a fresh connection.
    // It asks for balls after our last seq, so nothing is missed and repeats are ignored.
    const reconnectNow = () => {
      if (stopped || !ws) return;
      ws.onclose = null; ws.onmessage = null;
      try { ws.close(); } catch { /* already closed */ }
      clearTimeout(timer);
      setStatus('reconnecting');
      connect();
    };
    const watchdog = setInterval(() => { if (ws && Date.now() - lastMsg > 12_000) reconnectNow(); }, 4000);
    const goOffline = () => setStatus('reconnecting');
    addEventListener('online', reconnectNow);
    addEventListener('offline', goOffline);

    init();
    return () => {
      stopped = true; ws?.close(); clearTimeout(timer); clearInterval(watchdog);
      removeEventListener('online', reconnectNow); removeEventListener('offline', goOffline);
    };
  }, []);

  return { balls, score, notes, chat, status, error };
}

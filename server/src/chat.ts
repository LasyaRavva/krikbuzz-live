import { Router, type RequestHandler } from 'express';

export interface ChatMessage { id: string; userId: string; name: string; text: string; ts: number }
export interface ChatStore {
  insert(m: Omit<ChatMessage, 'id'>): Promise<ChatMessage>;
  recent(limit: number): Promise<ChatMessage[]>;
}

interface Deps {
  store: ChatStore;
  moderate: (text: string) => Promise<{ allowed: boolean }>;
  broadcast: (msg: object) => void;
  requireAuth: RequestHandler;
  now?: () => number;
}

const LIMIT = 5, WINDOW_MS = 10_000;

export function createChat({ store, moderate, broadcast, requireAuth, now = Date.now }: Deps) {
  const router = Router();
  const sent = new Map<string, number[]>(); // per fan, timestamps of recent attempts (in memory: per server instance)

  router.post('/:id/chat', requireAuth, async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    const { sub, name } = res.locals.user;

    const t = now();
    const recent = (sent.get(sub) ?? []).filter((x) => t - x < WINDOW_MS);
    if (recent.length >= LIMIT) {
      sent.set(sub, recent);
      return void res.status(429).json({ error: 'Slow down: 5 messages per 10 seconds' });
    }
    sent.set(sub, [...recent, t]);

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 300) return void res.status(400).json({ error: 'text must be 1-300 characters' });

    if (!(await moderate(text)).allowed) {
      return void res.status(422).json({ error: 'Message blocked: please keep chat respectful' });
    }
    const message = await store.insert({ userId: sub, name, text, ts: t });
    broadcast({ type: 'chat', ...message });
    res.status(201).json({ message });
  });

  router.get('/:id/chat', async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    res.json({ messages: await store.recent(50) });
  });

  return { router };
}

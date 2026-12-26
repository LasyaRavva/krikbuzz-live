import { Router, type RequestHandler } from 'express';
import { Ball, scoreOf } from './score.js';
import { answerFromFacts, buildFacts } from './stats.js';
import { ASK_PROMPT, COMMENTARY_PROMPT, grounded, templateLine, type LLM } from './ai.js';

export interface Commentary { seq: number; text: string; source: 'ai' | 'template' }
export interface CommentaryStore {
  save(c: Commentary): Promise<void>;
  since(seq: number): Promise<Commentary[]>;
}

interface Deps {
  getBalls: () => Ball[];
  commentaryLLM: LLM; // separate models have separate Groq quotas
  askLLM: LLM;
  commentaryPerMin?: number;
  commentaryPerDay?: number; // Groq free tier: 100 requests per model per day
  hasViewers?: () => boolean;
  store: CommentaryStore;
  broadcast: (msg: object) => void;
  requireAuth: RequestHandler;
}

export function createMatchAI({ getBalls, commentaryLLM, askLLM, store, broadcast, requireAuth, commentaryPerMin = 6, commentaryPerDay = 60, hasViewers = () => true }: Deps) {
  const router = Router();
  let inFlight = 0;
  let pausedUntil = 0; // after a 429 we stop calling the AI for a minute
  const tries: number[] = [];
  const dayTries: number[] = [];
  const memo = new Map<number, string>();

  /** Runs in the background after a ball is already live. Every ball gets a line. */
  async function onBall(ball: Ball) {
    const s = scoreOf(getBalls(), ball.innings);
    const facts = {
      delivery: `${ball.over - 1}.${ball.ball}`, batter: ball.batter, bowler: ball.bowler,
      over: ball.over, ball: ball.ball, runs: ball.runs, extra: ball.extra, wicket: ball.wicket, score: `${s.runs}/${s.wickets}`, overs: s.overs,
    };
    let text = templateLine(ball), source: Commentary['source'] = 'template';
    const now = Date.now();
    while (tries.length && now - tries[0]! > 60_000) tries.shift();
    while (dayTries.length && now - dayTries[0]! > 86_400_000) dayTries.shift();
    const notable = ball.wicket || ball.extra !== null || ball.runs >= 4;
    const budget = notable ? commentaryPerMin : Math.floor(commentaryPerMin * 0.5); // wickets, boundaries, extras get AI first
    // No fans watching or daily budget used up: skip the AI, template line only.
    if (hasViewers() && now >= pausedUntil && inFlight < 3 && tries.length < budget && dayTries.length < commentaryPerDay) {
      tries.push(now);
      dayTries.push(now);
      inFlight++;
      try {
        const line = (await commentaryLLM([{ role: 'system', content: COMMENTARY_PROMPT }, { role: 'user', content: JSON.stringify(facts) }], { temperature: 0.7, maxTokens: 250 })).trim();
        if (line && line.length <= 200 && !line.includes('\n') && grounded(line, facts)) { text = line; source = 'ai'; }
        else console.warn('Commentary AI fallback:', line ? `rejected line: ${line.slice(0, 120)}` : 'empty reply');
      } catch (err) {
        console.warn('Commentary AI fallback:', (err as Error).message);
        if ((err as Error).message.includes('429')) pausedUntil = Date.now() + 60_000;
      } finally { inFlight--; }
    }
    const c = { seq: ball.seq, text, source };
    memo.set(ball.seq, text);
    if (memo.size > 1000) memo.delete(memo.keys().next().value!);
    await store.save(c);
    broadcast({ type: 'commentary', ...c });
  }

  router.get('/:id/commentary', async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    res.json({ commentary: await store.since(Number(req.query.since) || 0) });
  });

  const asked = new Map<string, number[]>();
  router.post('/:id/ask', requireAuth, async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    const now = Date.now(), who = res.locals.user.sub;
    const recent = (asked.get(who) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 20) return void res.status(429).json({ error: 'Too many questions, try again in a minute' });
    asked.set(who, [...recent, now]);

    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 300) return void res.status(400).json({ error: 'question must be 1-300 characters' });

    const facts = buildFacts(getBalls());
    let raw: string;
    try {
      raw = await askLLM([{ role: 'system', content: ASK_PROMPT }, { role: 'user', content: `FACTS:\n${JSON.stringify(facts)}\n<q>${question}</q>` }], { json: true });
    } catch (err) {
      console.warn('Ask AI unavailable, answering from code:', (err as Error).message);
      return void res.json({ answer: answerFromFacts(question, facts) });
    }
    let verdict: { answerable?: boolean; answer?: string } = {};
    try { verdict = JSON.parse(raw); } catch { /* treated as unanswerable below */ }
    if (verdict.answerable !== true || !verdict.answer) {
      return void res.json({ answer: "I can only answer from this match's recorded balls, and that isn't in the data." });
    }
    if (!grounded(verdict.answer, facts)) {
      return void res.json({ answer: "I couldn't confirm that from the match data, so I won't guess." });
    }
    res.json({ answer: verdict.answer });
  });

  return { router, onBall, commentaryFor: (seq: number) => memo.get(seq) ?? null };
}

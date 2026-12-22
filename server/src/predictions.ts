import { Router, type RequestHandler } from 'express';
import { Ball, scoreOf } from './score.js';

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface Prediction { userId: string; name: string; matchId: string; innings: number; over: number; bucket: Bucket; points: number | null }
export interface PredictionStore {
  insert(p: Prediction): Promise<void>; // throws { code: 11000 } if this fan already predicted this over
  unscored(innings: number, over: number): Promise<(Prediction & { id: string })[]>;
  setPoints(updates: { id: string; points: number }[]): Promise<void>;
  pendingOvers(): Promise<{ innings: number; over: number }[]>;
  leaderboard(): Promise<{ userId: string; name: string; points: number; predictions: number }[]>;
}

export const bucketOf = (runs: number): Bucket => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(guess: Bucket, actualRuns: number) {
  const gap = Math.abs(BUCKETS.indexOf(guess) - BUCKETS.indexOf(bucketOf(actualRuns)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

export const overRuns = (balls: Ball[], innings: number, over: number) =>
  balls.filter((b) => b.innings === innings && b.over === over).reduce((t, b) => t + b.runs + (b.extra ? 1 : 0), 0);

const started = (balls: Ball[], innings: number, over: number) =>
  balls.some((b) => b.innings === innings && b.over === over);

/** The only over fans can predict: the next one that has not started yet. */
export function nextOver(balls: Ball[]) {
  const last = balls.at(-1);
  if (!last) return { innings: 1, over: 1 };
  const s = scoreOf(balls, last.innings);
  if (s.wickets >= 10 || s.legal >= 120) return { innings: last.innings + 1, over: 1 };
  let over = Math.floor(s.legal / 6) + 1;
  if (started(balls, last.innings, over)) over++;
  return over > 20 ? { innings: last.innings + 1, over: 1 } : { innings: last.innings, over };
}

function overFinished(balls: Ball[], innings: number, over: number) {
  return balls.some((b) => b.innings > innings || (b.innings === innings && (b.over > over || (b.over === over && b.ball === 6 && !b.extra))));
}

export function createPredictions(getBalls: () => Ball[], store: PredictionStore, requireAuth: RequestHandler) {
  const router = Router();

  router.post('/:id/predictions', requireAuth, async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    const { innings, over, bucket } = req.body ?? {};
    if (!Number.isInteger(innings) || !Number.isInteger(over) || !BUCKETS.includes(bucket)) {
      return void res.status(400).json({ error: 'innings, over and bucket (0-5, 6-10 or 11+) required' });
    }
    const next = nextOver(getBalls());
    if (innings !== next.innings || over !== next.over) {
      return void res.status(409).json({ error: 'Predictions are locked. Only the next over can be predicted.', next });
    }
    try {
      await store.insert({ userId: res.locals.user.sub, name: res.locals.user.name, matchId: 'demo', innings, over, bucket, points: null });
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      return void res.status(409).json({ error: 'You already predicted this over' });
    }
    res.status(201).json({ prediction: { innings, over, bucket } });
  });

  router.get('/:id/leaderboard', async (req, res) => {
    if (req.params.id !== 'demo') return void res.status(404).json({ error: 'Match not found' });
    res.json({ leaderboard: await store.leaderboard() });
  });

  /** Scores an over once it is finished. Safe to call twice: scored predictions are skipped. */
  async function settle(innings: number, over: number) {
    const balls = getBalls();
    if (!overFinished(balls, innings, over)) return;
    const actual = overRuns(balls, innings, over);
    const open = await store.unscored(innings, over);
    if (open.length) await store.setPoints(open.map((p) => ({ id: p.id, points: pointsFor(p.bucket, actual) })));
  }

  async function settlePending() {
    for (const { innings, over } of await store.pendingOvers()) await settle(innings, over);
  }

  return { router, settle, settlePending };
}

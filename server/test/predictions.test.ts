import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createAuth } from '../src/auth.js';
import { createPredictions, pointsFor, bucketOf, nextOver, type Prediction, type PredictionStore } from '../src/predictions.js';
import type { Ball } from '../src/score.js';

const mk = (over: number, ball: number, runs: number): Ball => ({
  type: 'ball', seq: 0, innings: 1, over, ball, batter: 'A', bowler: 'B', runs, extra: null, wicket: false,
});

test('buckets and points', () => {
  assert.equal(bucketOf(5), '0-5');
  assert.equal(bucketOf(10), '6-10');
  assert.equal(bucketOf(11), '11+');
  assert.equal(pointsFor('6-10', 7), 10);
  assert.equal(pointsFor('11+', 7), 3);
  assert.equal(pointsFor('0-5', 11), 0);
});

test('next over is the one that has not started', () => {
  assert.deepEqual(nextOver([mk(1, 1, 0), mk(1, 2, 0), mk(1, 3, 0)]), { innings: 1, over: 2 });
});

test('predict, lock, no double entry, scoring, leaderboard', async () => {
  const balls = [mk(1, 1, 0), mk(1, 2, 1), mk(1, 3, 0)];
  const rows: (Prediction & { id: string })[] = [];
  const store: PredictionStore = {
    insert: async (p) => {
      if (rows.some((r) => r.userId === p.userId && r.over === p.over)) throw { code: 11000 };
      rows.push({ ...p, id: String(rows.length) });
    },
    unscored: async (i, o) => rows.filter((r) => r.innings === i && r.over === o && r.points === null),
    setPoints: async (u) => u.forEach((x) => { rows[Number(x.id)]!.points = x.points; }),
    pendingOvers: async () => [],
    leaderboard: async () => rows.map((r) => ({ userId: r.userId, name: r.name, points: r.points ?? 0, predictions: 1 })),
  };
  const auth = createAuth({ findByEmail: async () => null, insert: async () => '1' }, 'x');
  const p = createPredictions(() => balls, store, auth.requireAuth);
  const app = express();
  app.use(express.json());
  app.use('/api/matches', p.router);
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const call = (user: string | null, path: string, body?: object) =>
    fetch(`http://localhost:${port}/api/matches/demo${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${jwt.sign({ sub: user, name: user, role: 'fan' }, 'x')}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  assert.equal((await call(null, '/predictions', { innings: 1, over: 2, bucket: '0-5' })).status, 401);
  assert.equal((await call('u1', '/predictions', { innings: 1, over: 2, bucket: '9' })).status, 400);
  assert.equal((await call('u1', '/predictions', { innings: 1, over: 1, bucket: '0-5' })).status, 409); // already started
  assert.equal((await call('u1', '/predictions', { innings: 1, over: 2, bucket: '6-10' })).status, 201);
  assert.equal((await call('u1', '/predictions', { innings: 1, over: 2, bucket: '0-5' })).status, 409); // twice
  assert.equal((await call('u2', '/predictions', { innings: 1, over: 2, bucket: '11+' })).status, 201);

  [1, 1, 1, 1, 1, 2].forEach((r, i) => balls.push(mk(2, i + 1, r))); // over 2 = 7 runs
  await p.settle(1, 2);
  await p.settle(1, 2); // second call must not double score
  const { leaderboard } = (await (await call(null, '/leaderboard')).json()) as { leaderboard: { name: string; points: number }[] };
  assert.deepEqual(leaderboard.map((r) => [r.name, r.points]), [['u1', 10], ['u2', 3]]);
  server.close();
});

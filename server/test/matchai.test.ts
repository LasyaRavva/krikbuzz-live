import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createAuth } from '../src/auth.js';
import { createMatchAI, type Commentary } from '../src/matchai.js';
import { buildFacts } from '../src/stats.js';
import { grounded } from '../src/ai.js';
import type { Ball } from '../src/score.js';

const mk = (seq: number, batter: string, runs: number, wicket = false): Ball => ({
  type: 'ball', seq, innings: 1, over: 1, ball: seq, batter, bowler: 'Meher', runs, extra: null, wicket,
});

test('facts: leaders are calculated by code', () => {
  const f = buildFacts([mk(1, 'Arjun', 4), mk(2, 'Kabir', 6), mk(3, 'Kabir', 1), mk(4, 'Arjun', 0, true)]) as any;
  assert.equal(f.currentInnings.leaders.topScorer.name, 'Kabir');
  assert.equal(f.currentInnings.leaders.topScorer.runs, 7);
  assert.equal(f.currentInnings.score.wickets, 1);
});

test('guard rejects numbers that are not in the facts', () => {
  assert.equal(grounded('Kabir has 7 runs', { runs: 7 }), true);
  assert.equal(grounded('Kabir has 70 runs', { runs: 7 }), false);
});

test('commentary falls back to a template and ask refuses or blocks invented numbers', async () => {
  const balls = [mk(1, 'Arjun', 4), mk(2, 'Kabir', 6)];
  const saved: Commentary[] = [];
  let reply = '';
  const auth = createAuth({ findByEmail: async () => null, insert: async () => '1' }, 'x');
  const { router, onBall } = createMatchAI({
    getBalls: () => balls, commentaryLLM: async () => reply, askLLM: async () => reply,
    store: { save: async (c) => void saved.push(c), since: async () => saved },
    broadcast: () => {}, requireAuth: auth.requireAuth,
  });

  reply = 'Kabir smashes a huge 99 metre six'; // invented number
  await onBall(balls[1]!);
  assert.equal(saved[0]!.source, 'template');
  reply = 'Kabir launches Meher into the stands';
  await onBall(balls[1]!);
  assert.equal(saved[1]!.source, 'ai');

  const app = express();
  app.use(express.json());
  app.use('/api/matches', router);
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const ask = async (question: string) =>
    (await (await fetch(`http://localhost:${port}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: 'u', name: 'u', role: 'fan' }, 'x')}` },
      body: JSON.stringify({ question }),
    })).json()) as { answer: string };

  reply = JSON.stringify({ answerable: true, answer: 'Kabir with 6 runs.' });
  assert.equal((await ask('top scorer?')).answer, 'Kabir with 6 runs.');
  reply = JSON.stringify({ answerable: true, answer: 'Kabir with 46 runs.' });
  assert.match((await ask('top scorer?')).answer, /won't guess/);
  reply = JSON.stringify({ answerable: false, answer: '' });
  assert.match((await ask('who will win the world cup?')).answer, /isn't in the data/);
  server.close();
});

test('after a 429 the commentary AI pauses and lines fall back to templates', async () => {
  const balls = [mk(1, 'Arjun', 4)];
  let calls = 0;
  const saved: Commentary[] = [];
  const { onBall } = createMatchAI({
    getBalls: () => balls, askLLM: async () => '',
    commentaryLLM: async () => { calls++; throw new Error('AI HTTP 429'); },
    store: { save: async (c) => void saved.push(c), since: async () => saved },
    broadcast: () => {}, requireAuth: (_q, _r, n) => n(),
  });
  await onBall(balls[0]!);
  await onBall(balls[0]!);
  assert.equal(calls, 1);
  assert.deepEqual(saved.map((c) => c.source), ['template', 'template']);
});

test('ask answers from code when the AI is down, and commentary skips AI with no viewers', async () => {
  const balls = [mk(1, 'Arjun', 4), mk(2, 'Kabir', 6)];
  let calls = 0;
  const saved: Commentary[] = [];
  const auth = createAuth({ findByEmail: async () => null, insert: async () => '1' }, 'x');
  const { router, onBall } = createMatchAI({
    getBalls: () => balls, hasViewers: () => false,
    commentaryLLM: async () => { calls++; return 'line'; },
    askLLM: async () => { throw new Error('AI HTTP 429'); },
    store: { save: async (c) => void saved.push(c), since: async () => saved },
    broadcast: () => {}, requireAuth: auth.requireAuth,
  });
  await onBall(balls[1]!);
  assert.equal(calls, 0);
  assert.equal(saved[0]!.source, 'template');

  const app = express();
  app.use(express.json());
  app.use('/api/matches', router);
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const ask = async (question: string) =>
    (await (await fetch(`http://localhost:${port}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: 'u', name: 'u', role: 'fan' }, 'x')}` },
      body: JSON.stringify({ question }),
    })).json()) as { answer: string };
  assert.match((await ask('Who is the top scorer?')).answer, /Kabir.*6 runs/);
  assert.match((await ask('Who will win the World Cup?')).answer, /isn't in the data/);
  server.close();
});

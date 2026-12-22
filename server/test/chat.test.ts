import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createAuth } from '../src/auth.js';
import { createChat, type ChatMessage } from '../src/chat.js';
import { createModerator } from '../src/moderation.js';

test('chat: saves and broadcasts, blocks abuse with 422, limits to 5 per 10s', async () => {
  const saved: ChatMessage[] = [], sent: object[] = [];
  const auth = createAuth({ findByEmail: async () => null, insert: async () => '1' }, 'x');
  const { router } = createChat({
    store: { insert: async (m) => { const r = { ...m, id: String(saved.length) }; saved.push(r); return r; }, recent: async () => saved },
    moderate: async (t) => ({ allowed: !t.includes('abuse') }),
    broadcast: (m) => sent.push(m),
    requireAuth: auth.requireAuth,
  });
  const app = express();
  app.use(express.json());
  app.use('/api/matches', router);
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const say = (user: string, text: string) =>
    fetch(`http://localhost:${port}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: user, name: user, role: 'fan' }, 'x')}` },
      body: JSON.stringify({ text }),
    });

  assert.equal((await say('u1', 'what a shot')).status, 201);
  assert.equal(sent.length, 1);
  assert.equal((await say('u1', 'this is abuse')).status, 422);
  assert.equal(saved.length, 1); // blocked message was not saved
  for (let i = 0; i < 3; i++) assert.equal((await say('u1', `hi ${i}`)).status, 201); // 5 attempts so far
  assert.equal((await say('u1', 'one more')).status, 429);
  assert.equal((await say('u2', 'hello')).status, 201); // other fans are not affected
  server.close();
});

test('moderator: word list, AI verdict, and AI down', async () => {
  const ai = (body: unknown, ok = true) => (async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch;
  const verdict = (abusive: boolean) => ({ choices: [{ message: { content: JSON.stringify({ abusive }) } }] });

  let called = false;
  const spy = (async () => { called = true; throw new Error('should not be called'); }) as unknown as typeof fetch;
  assert.equal((await createModerator({ apiKey: 'k', fetchImpl: spy })('you bastard')).allowed, false);
  assert.equal(called, false);
  assert.equal((await createModerator({ apiKey: 'k', fetchImpl: ai(verdict(true)) })('subtle insult')).allowed, false);
  assert.equal((await createModerator({ apiKey: 'k', fetchImpl: ai(verdict(false)) })('great over')).allowed, true);
  assert.equal((await createModerator({ apiKey: 'k', fetchImpl: ai({}, false) })('great over')).allowed, true);
});

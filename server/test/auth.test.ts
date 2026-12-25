import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createAuth, type User, type UserStore } from '../src/auth.js';

test('signup makes a fan, login works, admin route is protected', async () => {
  const saved: (User & { id: string })[] = [];
  const store: UserStore = {
    findByEmail: async (e) => saved.find((u) => u.email === e) ?? null,
    insert: async (u) => {
      if (saved.some((x) => x.email === u.email)) throw { code: 11000 };
      saved.push({ ...u, id: '1' });
      return '1';
    },
  };
  const { router, requireAuth, requireAdmin } = createAuth(store, 'test-secret', 'Boss@Example.com');
  const app = express();
  app.use(express.json());
  app.use('/api/auth', router);
  app.post('/admin', requireAuth, requireAdmin, (_q, r) => void r.json({}));
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const post = (path: string, body: object, token = '') =>
    fetch(`http://localhost:${port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  const creds = { email: 'a@b.com', password: 'secret123', name: 'A', role: 'admin' };

  const signup = await post('/api/auth/signup', creds);
  const { token, user } = (await signup.json()) as { token: string; user: { role: string } };
  assert.equal(user.role, 'fan');
  assert.equal((await post('/api/auth/signup', creds)).status, 409);
  assert.equal((await post('/api/auth/login', creds)).status, 200);
  assert.equal((await post('/api/auth/login', { ...creds, password: 'nope123' })).status, 401);
  assert.equal((await post('/admin', {})).status, 401);
  assert.equal((await post('/admin', {}, token)).status, 403);
  // The email in ADMIN_EMAIL becomes admin (any letter case) and can use the admin route.
  const boss = await post('/api/auth/signup', { email: 'boss@example.com', password: 'secret123', name: 'Boss' });
  const bossData = (await boss.json()) as { token: string; user: { role: string } };
  assert.equal(bossData.user.role, 'admin');
  assert.equal((await post('/admin', {}, bossData.token)).status, 200);
  server.close();
});

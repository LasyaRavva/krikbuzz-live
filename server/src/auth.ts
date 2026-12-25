import { Router, type RequestHandler } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export type Role = 'fan' | 'admin';
export interface User { email: string; name: string; passwordHash: string; role: Role }
export interface UserStore {
  findByEmail(email: string): Promise<(User & { id: string }) | null>;
  insert(user: User): Promise<string>; // throws { code: 11000 } if email exists
}

export function createAuth(store: UserStore, secret: string, adminEmail?: string) {
  const router = Router();
  const session = (u: { id: string; email: string; name: string; role: Role }) => ({
    token: jwt.sign({ sub: u.id, name: u.name, role: u.role }, secret, { expiresIn: '7d' }),
    user: { id: u.id, email: u.email, name: u.name, role: u.role }, // never send the hash
  });

  router.post('/signup', async (req, res) => {
    const { email, password, name } = req.body ?? {};
    if (typeof email !== 'string' || !email.includes('@') || typeof name !== 'string' || !name.trim()
      || typeof password !== 'string' || password.length < 6) {
      return void res.status(400).json({ error: 'Valid email, name and 6+ character password required' });
    }
    // Role is decided here, never by the client. Only the email set in ADMIN_EMAIL becomes admin.
    const clean = email.trim().toLowerCase();
    const user: User = {
      email: clean, name: name.trim(), role: adminEmail && clean === adminEmail.trim().toLowerCase() ? 'admin' : 'fan',
      passwordHash: await bcrypt.hash(password, 10),
    };
    try {
      const id = await store.insert({ ...user });
      res.status(201).json(session({ ...user, id }));
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      res.status(409).json({ error: 'Email already registered' });
    }
  });

  router.post('/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return void res.status(400).json({ error: 'Email and password required' });
    }
    const user = await store.findByEmail(email.trim().toLowerCase());
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return void res.status(401).json({ error: 'Wrong email or password' });
    }
    res.json(session(user));
  });

  const requireAuth: RequestHandler = (req, res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    try {
      res.locals.user = jwt.verify(token ?? '', secret);
      next();
    } catch {
      res.status(401).json({ error: 'Login required' });
    }
  };

  const requireAdmin: RequestHandler = (_req, res, next) => {
    if (res.locals.user?.role !== 'admin') return void res.status(403).json({ error: 'Admin only' });
    next();
  };

  return { router, requireAuth, requireAdmin };
}

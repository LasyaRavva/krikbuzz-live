import { MongoClient } from 'mongodb';
import type { Ball } from './score.js';
import type { User, UserStore } from './auth.js';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is missing');

const client = new MongoClient(uri);
await client.connect();

export const ballsCollection = client.db().collection<Ball>('balls');
await ballsCollection.createIndex({ seq: 1 }, { unique: true });

export const loadBalls = () =>
  ballsCollection.find({}, { projection: { _id: 0 } }).sort({ seq: 1 }).toArray();

export const saveBall = (ball: Ball) =>
  ballsCollection.replaceOne({ seq: ball.seq }, ball, { upsert: true });

const users = client.db().collection<User>('users');
await users.createIndex({ email: 1 }, { unique: true });

export const userStore: UserStore = {
  async findByEmail(email) {
    const u = await users.findOne({ email });
    return u ? { id: String(u._id), email: u.email, name: u.name, role: u.role, passwordHash: u.passwordHash } : null;
  },
  async insert(user) {
    return String((await users.insertOne(user)).insertedId);
  },
};

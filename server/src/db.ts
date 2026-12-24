import { MongoClient, ObjectId } from 'mongodb';
import type { Ball } from './score.js';
import type { User, UserStore } from './auth.js';
import type { Prediction, PredictionStore } from './predictions.js';
import type { ChatMessage, ChatStore } from './chat.js';
import type { Commentary, CommentaryStore } from './matchai.js';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is missing');

const client = new MongoClient(uri);
await client.connect();

export const ballsCollection = client.db().collection<Ball>('balls');
await ballsCollection.createIndex({ seq: 1 }, { unique: true });

/** Only the newest 3000 balls are needed in memory: the current innings plus recent history. */
export const loadBalls = async () =>
  (await ballsCollection.find({}, { projection: { _id: 0 } }).sort({ seq: -1 }).limit(3000).toArray()).reverse();

/** Free Atlas has 512 MB and the match never stops, so delete balls older than the newest `keep`. */
export async function prune(keep: number) {
  const newest = await ballsCollection.find({}, { projection: { seq: 1 } }).sort({ seq: -1 }).limit(1).next();
  if (!newest) return;
  const cutoff = newest.seq - keep;
  await ballsCollection.deleteMany({ seq: { $lt: cutoff } });
  await commentary.deleteMany({ seq: { $lt: cutoff } });
}

const SAME = ['innings', 'over', 'ball', 'batter', 'bowler', 'runs', 'extra', 'wicket'] as const;

/** Insert only. If this seq already exists with different content, another server is writing too. */
export async function saveBall(ball: Ball) {
  try {
    await ballsCollection.insertOne({ ...ball });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    const saved = await ballsCollection.findOne({ seq: ball.seq });
    if (!saved || SAME.some((k) => saved[k] !== ball[k])) throw new Error('BALL_CONFLICT');
  }
}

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

const preds = client.db().collection<Prediction>('predictions');
await preds.createIndex({ userId: 1, matchId: 1, innings: 1, over: 1 }, { unique: true }); // one prediction per fan per over

export const predictionStore: PredictionStore = {
  async insert(p) { await preds.insertOne({ ...p }); },
  async unscored(innings, over) {
    const docs = await preds.find({ innings, over, points: null }).toArray();
    return docs.map((d) => ({ ...d, id: String(d._id) }));
  },
  async setPoints(updates) {
    await preds.bulkWrite(updates.map((u) => ({
      updateOne: { filter: { _id: new ObjectId(u.id), points: null }, update: { $set: { points: u.points } } },
    })));
  },
  async pendingOvers() {
    const rows = await preds.aggregate<{ _id: { innings: number; over: number } }>([
      { $match: { points: null } }, { $group: { _id: { innings: '$innings', over: '$over' } } },
    ]).toArray();
    return rows.map((r) => r._id);
  },
  async leaderboard() {
    const rows = await preds.aggregate<{ _id: string; name: string; points: number; predictions: number }>([
      { $group: { _id: '$userId', name: { $last: '$name' }, points: { $sum: { $ifNull: ['$points', 0] } }, predictions: { $sum: 1 } } },
      { $sort: { points: -1, name: 1 } }, { $limit: 50 },
    ]).toArray();
    return rows.map((r) => ({ userId: r._id, name: r.name, points: r.points, predictions: r.predictions }));
  },
};

const chat = client.db().collection<Omit<ChatMessage, 'id'>>('chat');
await chat.createIndex({ ts: -1 });

export const chatStore: ChatStore = {
  async insert(m) {
    const r = await chat.insertOne({ ...m });
    return { ...m, id: String(r.insertedId) };
  },
  async recent(limit) {
    const docs = await chat.find().sort({ ts: -1 }).limit(limit).toArray();
    return docs.reverse().map((d) => ({ id: String(d._id), userId: d.userId, name: d.name, text: d.text, ts: d.ts }));
  },
};

const commentary = client.db().collection<Commentary>('commentary');
await commentary.createIndex({ seq: 1 }, { unique: true });

export const commentaryStore: CommentaryStore = {
  async save(c) { await commentary.replaceOne({ seq: c.seq }, c, { upsert: true }); },
  async since(seq) {
    return commentary.find({ seq: { $gt: seq } }, { projection: { _id: 0 } }).sort({ seq: 1 }).limit(200).toArray();
  },
};

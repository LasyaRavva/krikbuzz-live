import { MongoClient } from 'mongodb';
import type { Ball } from './score.js';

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

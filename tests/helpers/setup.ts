import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { MemoryCache, setCache } from '../../src/lib/cache';
import { PaystackClient, setPaystackClient } from '../../src/services/paystack.service';
import { Mail, setMailer } from '../../src/services/mailer.service';

let mongo: MongoMemoryServer;
export const app = createApp();

// fake Paystack
export const fakePaystack = {
  txs: new Map<string, { amount: number; status: string }>(),
  initialize: async (i: { reference: string; amountKobo: number }) => {
    fakePaystack.txs.set(i.reference, { amount: i.amountKobo, status: 'pending' });
    return { authorization_url: `https://checkout.paystack.com/${i.reference}`, access_code: 'ac_test', reference: i.reference };
  },
  verify: async (reference: string) => {
    const tx = fakePaystack.txs.get(reference);
    return { status: tx?.status ?? 'failed', reference, amount: tx?.amount ?? 0, currency: 'NGN', channel: 'card', paid_at: new Date().toISOString() };
  },
  markPaid(reference: string) {
    const tx = this.txs.get(reference);
    if (tx) tx.status = 'success';
  },
};

export const sentMail: Mail[] = [];

export function useTestDb() {
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    setPaystackClient(fakePaystack as unknown as PaystackClient);
    setMailer({ send: async (m) => void sentMail.push(m) });
  });
  beforeEach(async () => {
    setCache(new MemoryCache());
    sentMail.length = 0;
    await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });
}

let n = 0;
export async function registerUser(role: 'creator' | 'eventee', name = `${role} ${++n}`) {
  const email = `${role}${n}-${Date.now()}@test.com`;
  const res = await request(app).post('/api/v1/auth/register').send({ name, email, password: 'password123', role });
  return { token: res.body.data.token as string, user: res.body.data.user, email };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export const futureDate = (days: number) => new Date(Date.now() + days * 86400000).toISOString();

export async function createEvent(token: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post('/api/v1/events')
    .set(auth(token))
    .send({ title: 'Afrobeats Live', venue: 'Eko Hotel', startsAt: futureDate(14), price: 5000, capacity: 100, category: 'concert', ...overrides });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data;
}

export async function buyTickets(token: string, eventId: string, quantity = 1, reminders?: unknown[]) {
  const co = await request(app).post(`/api/v1/events/${eventId}/checkout`).set(auth(token)).send({ quantity, reminders });
  if (co.status !== 201) throw new Error(JSON.stringify(co.body));
  fakePaystack.markPaid(co.body.data.reference);
  const v = await request(app).get(`/api/v1/payments/verify/${co.body.data.reference}`).set(auth(token));
  return { reference: co.body.data.reference as string, tickets: v.body.data.tickets as { _id: string; code: string; qrCode: string }[], verify: v };
}

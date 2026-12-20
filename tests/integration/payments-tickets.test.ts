import crypto from 'crypto';
import request from 'supertest';
import { app, auth, buyTickets, createEvent, fakePaystack, registerUser, useTestDb } from '../helpers/setup';
import { Ticket } from '../../src/models/Ticket';
import { Event } from '../../src/models/Event';
import { buildQrPayload } from '../../src/services/qr.service';

useTestDb();

describe('payments (Paystack)', () => {
  it('checkout returns a Paystack URL; verify issues QR tickets exactly once', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { price: 2500 });

    const co = await request(app).post(`/api/v1/events/${ev._id}/checkout`).set(auth(e.token)).send({ quantity: 2 });
    expect(co.status).toBe(201);
    expect(co.body.data.amount).toBe(5000);
    expect(co.body.data.authorizationUrl).toContain('paystack');

    // not paid yet
    const pending = await request(app).get(`/api/v1/payments/verify/${co.body.data.reference}`).set(auth(e.token));
    expect(pending.body.data.status).toBe('pending');
    expect(await Ticket.countDocuments()).toBe(0);

    fakePaystack.markPaid(co.body.data.reference);
    const v1 = await request(app).get(`/api/v1/payments/verify/${co.body.data.reference}`).set(auth(e.token));
    expect(v1.body.data.status).toBe('success');
    expect(v1.body.data.tickets).toHaveLength(2);
    expect(v1.body.data.tickets[0].qrCode).toMatch(/^data:image\/png/);

    const v2 = await request(app).get(`/api/v1/payments/verify/${co.body.data.reference}`).set(auth(e.token));
    expect(v2.body.data.tickets).toHaveLength(2);
    expect(await Ticket.countDocuments()).toBe(2);
    expect((await Event.findById(ev._id))!.ticketsSold).toBe(2);
  });

  it('webhook needs a valid signature and fulfils the payment', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { price: 1000 });
    const co = await request(app).post(`/api/v1/events/${ev._id}/checkout`).set(auth(e.token)).send({ quantity: 1 });
    const body = JSON.stringify({ event: 'charge.success', data: { reference: co.body.data.reference, amount: 100000, channel: 'card' } });

    const bad = await request(app).post('/api/v1/payments/webhook').set('x-paystack-signature', 'nope').set('Content-Type', 'application/json').send(body);
    expect(bad.status).toBe(401);

    const sig = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!).update(body).digest('hex');
    const good = await request(app).post('/api/v1/payments/webhook').set('x-paystack-signature', sig).set('Content-Type', 'application/json').send(body);
    expect(good.status).toBe(200);
    expect(await Ticket.countDocuments({ eventee: e.user._id })).toBe(1);
  });

  it('free events issue tickets without payment and respect capacity', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { price: 0, capacity: 2 });
    const ok = await request(app).post(`/api/v1/events/${ev._id}/checkout`).set(auth(e.token)).send({ quantity: 2 });
    expect(ok.status).toBe(201);
    expect(ok.body.data.tickets).toHaveLength(2);
    const full = await request(app).post(`/api/v1/events/${ev._id}/checkout`).set(auth(e.token)).send({ quantity: 1 });
    expect(full.status).toBe(409);
  });

  it('creators see payment details for their events only', async () => {
    const c = await registerUser('creator');
    const other = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { price: 3000 });
    await buyTickets(e.token, ev._id, 1);
    await request(app).post(`/api/v1/events/${ev._id}/checkout`).set(auth(e.token)).send({ quantity: 1 }); // left pending

    const res = await request(app).get('/api/v1/payments').set(auth(c.token));
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.summary.success).toEqual({ count: 1, amount: 3000 });
    expect(res.body.data.items[0].eventee.email).toBeDefined();

    const none = await request(app).get('/api/v1/payments').set(auth(other.token));
    expect(none.body.data.total).toBe(0);
  });
});

describe('QR ticket scanning', () => {
  it('admits a valid ticket once and rejects reuse, forgery and other creators', async () => {
    const c = await registerUser('creator');
    const intruder = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token);
    const { tickets } = await buyTickets(e.token, ev._id, 1);
    const qr = buildQrPayload(tickets[0].code);

    expect((await request(app).post('/api/v1/tickets/scan').set(auth(intruder.token)).send({ qr })).status).toBe(403);

    const ok = await request(app).post('/api/v1/tickets/scan').set(auth(c.token)).send({ qr, eventId: ev._id });
    expect(ok.status).toBe(200);
    expect(ok.body.data.valid).toBe(true);

    expect((await request(app).post('/api/v1/tickets/scan').set(auth(c.token)).send({ qr })).status).toBe(409);
    expect((await request(app).post('/api/v1/tickets/scan').set(auth(c.token)).send({ qr: qr.replace(/.$/, 'Z') + 'Z' })).status).toBe(400);
    expect((await request(app).post('/api/v1/tickets/scan').set(auth(e.token)).send({ qr })).status).toBe(403);
  });

  it('serves the QR as a PNG to the ticket owner', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token);
    const { tickets } = await buyTickets(e.token, ev._id, 1);
    const png = await request(app).get(`/api/v1/tickets/${tickets[0]._id}/qr.png`).set(auth(e.token));
    expect(png.headers['content-type']).toContain('image/png');
    const mine = await request(app).get('/api/v1/tickets/mine').set(auth(e.token));
    expect(mine.body.data).toHaveLength(1);
  });
});

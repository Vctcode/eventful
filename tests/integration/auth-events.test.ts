import request from 'supertest';
import { app, auth, createEvent, futureDate, registerUser, useTestDb, buyTickets } from '../helpers/setup';

useTestDb();

describe('auth', () => {
  it('registers, logs in and returns the current user', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'Ada', email: 'ada@x.com', password: 'password123', role: 'creator' });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.password).toBeUndefined();

    const dup = await request(app).post('/api/v1/auth/register').send({ name: 'Ada', email: 'ada@x.com', password: 'password123', role: 'creator' });
    expect(dup.status).toBe(409);

    const bad = await request(app).post('/api/v1/auth/login').send({ email: 'ada@x.com', password: 'wrong' });
    expect(bad.status).toBe(401);

    const login = await request(app).post('/api/v1/auth/login').send({ email: 'ada@x.com', password: 'password123' });
    expect(login.status).toBe(200);
    const me = await request(app).get('/api/v1/auth/me').set(auth(login.body.data.token));
    expect(me.body.data.email).toBe('ada@x.com');
  });

  it('rejects missing/invalid tokens and validates input', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth('garbage'))).status).toBe(401);
    const v = await request(app).post('/api/v1/auth/register').send({ email: 'nope' });
    expect(v.status).toBe(400);
  });
});

describe('events', () => {
  it('only creators can create events; eventees are forbidden', async () => {
    const e = await registerUser('eventee');
    const res = await request(app).post('/api/v1/events').set(auth(e.token)).send({ title: 'X party', venue: 'Ikeja', startsAt: futureDate(3), price: 0, capacity: 5 });
    expect(res.status).toBe(403);
  });

  it('rejects events in the past', async () => {
    const c = await registerUser('creator');
    const res = await request(app).post('/api/v1/events').set(auth(c.token)).send({ title: 'Old', venue: 'Ikeja', startsAt: '2001-01-01', price: 0, capacity: 5 });
    expect(res.status).toBe(400);
  });

  it('creates, lists publicly, shows share links and lists my events', async () => {
    const c = await registerUser('creator');
    const ev = await createEvent(c.token, { reminders: [{ value: 1, unit: 'weeks' }, 60] });
    expect(ev.reminderOffsets).toEqual([10080, 60]);
    expect(ev.share.links.whatsapp).toContain('wa.me');

    const list = await request(app).get('/api/v1/events?category=concert');
    expect(list.body.data.total).toBe(1);
    expect(list.body.data.items[0].ticketsLeft).toBe(100);

    const one = await request(app).get(`/api/v1/events/${ev._id}`);
    expect(one.body.data.title).toBe('Afrobeats Live');

    const mine = await request(app).get('/api/v1/events/mine').set(auth(c.token));
    expect(mine.body.data).toHaveLength(1);

    const page = await request(app).get(`/share/events/${ev._id}`);
    expect(page.text).toContain('og:title');
  });

  it('serves cached details and invalidates on update', async () => {
    const c = await registerUser('creator');
    const ev = await createEvent(c.token);
    await request(app).get(`/api/v1/events/${ev._id}`); // warm cache
    await request(app).patch(`/api/v1/events/${ev._id}`).set(auth(c.token)).send({ title: 'Renamed show' });
    const one = await request(app).get(`/api/v1/events/${ev._id}`);
    expect(one.body.data.title).toBe('Renamed show');
  });

  it('stops other creators editing my event', async () => {
    const a = await registerUser('creator');
    const b = await registerUser('creator');
    const ev = await createEvent(a.token);
    const res = await request(app).patch(`/api/v1/events/${ev._id}`).set(auth(b.token)).send({ title: 'Hijacked' });
    expect(res.status).toBe(403);
  });

  it('creator sees who applied; eventee sees what they are attending', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee', 'Tunde');
    const ev = await createEvent(c.token);
    await buyTickets(e.token, ev._id, 2);

    const att = await request(app).get(`/api/v1/events/${ev._id}/attendees`).set(auth(c.token));
    expect(att.body.data.count).toBe(1);
    expect(att.body.data.attendees[0]).toMatchObject({ name: 'Tunde', tickets: 2, scanned: 0 });

    const going = await request(app).get('/api/v1/events/attending').set(auth(e.token));
    expect(going.body.data[0].myTickets).toBe(2);

    expect((await request(app).get(`/api/v1/events/${ev._id}/attendees`).set(auth(e.token))).status).toBe(403);
  });
});

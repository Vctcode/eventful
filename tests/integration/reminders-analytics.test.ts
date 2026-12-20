import request from 'supertest';
import { app, auth, buyTickets, createEvent, futureDate, registerUser, sentMail, useTestDb } from '../helpers/setup';
import { Reminder } from '../../src/models/Reminder';
import { processDueReminders } from '../../src/services/reminder.service';
import { buildQrPayload } from '../../src/services/qr.service';

useTestDb();

describe('reminders', () => {
  it('schedules creator defaults + eventee choices on purchase, and lets eventees manage their own', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { reminders: [{ value: 1, unit: 'weeks' }, { value: 1, unit: 'days' }] });
    await buyTickets(e.token, ev._id, 1, [{ value: 3, unit: 'hours' }]);

    const list = await request(app).get(`/api/v1/events/${ev._id}/reminders`).set(auth(e.token));
    expect(list.body.data.map((r: { offsetMinutes: number }) => r.offsetMinutes).sort((a: number, b: number) => a - b)).toEqual([180, 1440, 10080]);
    expect(list.body.data.find((r: { offsetMinutes: number }) => r.offsetMinutes === 180).source).toBe('eventee');

    const add = await request(app).post(`/api/v1/events/${ev._id}/reminders`).set(auth(e.token)).send({ reminders: [30, { value: 30, unit: 'days' }] });
    expect(add.status).toBe(201);
    expect(add.body.skipped).toBe(1); // event is only 14 days out

    const del = await request(app).delete(`/api/v1/events/${ev._id}/reminders/${add.body.data[0]._id}`).set(auth(e.token));
    expect(del.body.data.status).toBe('cancelled');
  });

  it('only ticket holders can set reminders', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token);
    const res = await request(app).post(`/api/v1/events/${ev._id}/reminders`).set(auth(e.token)).send({ reminders: [60] });
    expect(res.status).toBe(403);
  });

  it('reschedules when the creator moves the event, and the worker sends due reminders', async () => {
    const c = await registerUser('creator');
    const e = await registerUser('eventee');
    const ev = await createEvent(c.token, { reminders: [1440] });
    await buyTickets(e.token, ev._id, 1);

    const newStart = futureDate(3);
    await request(app).patch(`/api/v1/events/${ev._id}`).set(auth(c.token)).send({ startsAt: newStart });
    const r = await Reminder.findOne({ event: ev._id });
    expect(r!.sendAt.toISOString()).toBe(new Date(new Date(newStart).getTime() - 1440 * 60000).toISOString());

    expect(await processDueReminders(new Date())).toBe(0);
    const sent = await processDueReminders(new Date(Date.now() + 3 * 86400000));
    expect(sent).toBe(1);
    expect(sentMail[0].to).toBe(e.email);
    expect(sentMail[0].subject).toContain('1 day(s)');
    expect((await Reminder.findById(r!._id))!.status).toBe('sent');
  });
});

describe('analytics', () => {
  it('reports tickets, attendees (scanned) and revenue overall and per event', async () => {
    const c = await registerUser('creator');
    const e1 = await registerUser('eventee');
    const e2 = await registerUser('eventee');
    const evA = await createEvent(c.token, { price: 1000, capacity: 10, title: 'Event A' });
    const evB = await createEvent(c.token, { price: 2000, capacity: 10, title: 'Event B' });

    const { tickets } = await buyTickets(e1.token, evA._id, 2);
    await buyTickets(e2.token, evA._id, 1);
    await buyTickets(e2.token, evB._id, 1);
    await request(app).post('/api/v1/tickets/scan').set(auth(c.token)).send({ qr: buildQrPayload(tickets[0].code) });

    const ov = await request(app).get('/api/v1/analytics/overview').set(auth(c.token));
    expect(ov.body.data).toMatchObject({ totalEvents: 2, ticketsSold: 4, totalAttendees: 1, uniqueBuyers: 2, totalRevenue: 5000 });
    expect(ov.body.data.events).toHaveLength(2);

    const a = await request(app).get(`/api/v1/analytics/events/${evA._id}`).set(auth(c.token));
    expect(a.body.data).toMatchObject({ ticketsSold: 3, ticketsScanned: 1, uniqueBuyers: 2, uniqueAttendees: 1, totalRevenue: 3000, fillRate: 0.3 });
    expect(a.body.data.salesByDay[0].tickets).toBe(3);

    const other = await registerUser('creator');
    expect((await request(app).get(`/api/v1/analytics/events/${evA._id}`).set(auth(other.token))).status).toBe(403);
    expect((await request(app).get('/api/v1/analytics/overview').set(auth(e1.token))).status).toBe(403);
  });
});

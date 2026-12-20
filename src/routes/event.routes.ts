import { Router } from 'express';
import crypto from 'crypto';
import { Types } from 'mongoose';
import { Event } from '../models/Event';
import { Payment } from '../models/Payment';
import { Reminder } from '../models/Reminder';
import { Ticket } from '../models/Ticket';
import { authenticate, authorize } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError, forbidden, notFound } from '../utils/AppError';
import { cached, cacheKeys, invalidateEvent } from '../lib/cache';
import { buildShareLinks } from '../services/share.service';
import { paystack, toKobo } from '../services/paystack.service';
import { issueTickets, reserveSeats } from '../services/ticket.service';
import {
  cancelEventReminders,
  describeOffset,
  rescheduleEventReminders,
  scheduleReminders,
} from '../services/reminder.service';
import { checkoutSchema, createEventSchema, listEventsQuery, reminderSchema, updateEventSchema } from './schemas';
import { env } from '../config/env';

const r = Router();

async function ownedEvent(id: string, userId: string) {
  const event = await Event.findById(id);
  if (!event) throw notFound('Event');
  if (event.creator.toString() !== userId) throw forbidden('You do not own this event');
  return event;
}

r.get(
  '/',
  validate(listEventsQuery, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as {
      q?: string; category?: string; from?: Date; to?: Date; includePast?: string; page: number; limit: number;
    };
    const key = cacheKeys.eventsList(JSON.stringify(q));
    const data = await cached(key, async () => {
      const filter: Record<string, unknown> = { status: 'published' };
      if (q.category) filter.category = q.category;
      if (q.q) filter.$text = { $search: q.q };
      const startsAt: Record<string, Date> = {};
      if (q.includePast !== 'true') startsAt.$gte = new Date();
      if (q.from) startsAt.$gte = q.from;
      if (q.to) startsAt.$lte = q.to;
      if (Object.keys(startsAt).length) filter.startsAt = startsAt;
      const [items, total] = await Promise.all([
        Event.find(filter).sort({ startsAt: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).populate('creator', 'name').lean(),
        Event.countDocuments(filter),
      ]);
      return {
        items: items.map((e) => ({ ...e, ticketsLeft: e.capacity - e.ticketsSold })),
        page: q.page,
        limit: q.limit,
        total,
        pages: Math.ceil(total / q.limit),
      };
    }, 30);
    res.json({ success: true, data });
  }),
);

r.get(
  '/mine',
  authenticate,
  authorize('creator'),
  asyncHandler(async (req, res) => {
    const events = await Event.find({ creator: req.user!.id }).sort({ startsAt: -1 }).lean();
    res.json({ success: true, data: events });
  }),
);

r.get(
  '/attending',
  authenticate,
  authorize('eventee'),
  asyncHandler(async (req, res) => {
    const eventIds = await Ticket.distinct('event', { eventee: req.user!.id, status: { $ne: 'cancelled' } });
    const events = await Event.find({ _id: { $in: eventIds } }).sort({ startsAt: 1 }).lean();
    const counts = await Ticket.aggregate([
      { $match: { eventee: new Types.ObjectId(req.user!.id), status: { $ne: 'cancelled' } } },
      { $group: { _id: '$event', tickets: { $sum: 1 } } },
    ]);
    const byId = new Map(counts.map((c) => [c._id.toString(), c.tickets]));
    res.json({ success: true, data: events.map((e) => ({ ...e, myTickets: byId.get(e._id.toString()) ?? 0 })) });
  }),
);

r.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const event = await cached(cacheKeys.event(id), async () => {
      const e = await Event.findById(id).populate('creator', 'name').lean();
      if (!e) return null;
      return { ...e, ticketsLeft: e.capacity - e.ticketsSold, share: buildShareLinks(e) };
    });
    if (!event) throw notFound('Event');
    res.json({ success: true, data: event });
  }),
);

r.get(
  '/:id/share',
  asyncHandler(async (req, res) => {
    const event = await Event.findById(req.params.id).lean();
    if (!event) throw notFound('Event');
    res.json({ success: true, data: buildShareLinks(event) });
  }),
);

r.post(
  '/',
  authenticate,
  authorize('creator'),
  validate(createEventSchema),
  asyncHandler(async (req, res) => {
    const { reminders, ...rest } = req.body;
    const event = await Event.create({ ...rest, creator: req.user!.id, reminderOffsets: reminders ?? [1440] });
    await invalidateEvent(event._id.toString(), req.user!.id);
    res.status(201).json({ success: true, data: { ...event.toObject(), share: buildShareLinks(event) } });
  }),
);

r.patch(
  '/:id',
  authenticate,
  authorize('creator'),
  validate(updateEventSchema),
  asyncHandler(async (req, res) => {
    const event = await ownedEvent(String(req.params.id), req.user!.id);
    const { reminders, ...rest } = req.body;
    if (rest.capacity !== undefined && rest.capacity < event.ticketsSold) {
      throw new AppError(400, `Capacity cannot be below tickets already sold (${event.ticketsSold})`);
    }
    const timingChanged = (rest.startsAt && +rest.startsAt !== +event.startsAt) || reminders !== undefined;
    Object.assign(event, rest);
    if (reminders !== undefined) event.reminderOffsets = reminders;
    await event.save();
    if (timingChanged) await rescheduleEventReminders(event._id);
    await invalidateEvent(event._id.toString(), req.user!.id);
    res.json({ success: true, data: event });
  }),
);

r.delete(
  '/:id',
  authenticate,
  authorize('creator'),
  asyncHandler(async (req, res) => {
    const event = await ownedEvent(String(req.params.id), req.user!.id);
    event.status = 'cancelled';
    await event.save();
    await cancelEventReminders(event._id);
    await invalidateEvent(event._id.toString(), req.user!.id);
    res.json({ success: true, message: 'Event cancelled', data: event });
  }),
);

r.get(
  '/:id/attendees',
  authenticate,
  authorize('creator'),
  asyncHandler(async (req, res) => {
    const event = await ownedEvent(String(req.params.id), req.user!.id);
    const rows = await Ticket.aggregate([
      { $match: { event: event._id, status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: '$eventee',
          tickets: { $sum: 1 },
          scanned: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
          firstBoughtAt: { $min: '$createdAt' },
        },
      },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: '$user' },
      {
        $project: {
          _id: 0, eventeeId: '$_id', name: '$user.name', email: '$user.email', tickets: 1, scanned: 1, firstBoughtAt: 1,
        },
      },
      { $sort: { firstBoughtAt: 1 } },
    ]);
    res.json({ success: true, data: { eventId: event._id, count: rows.length, attendees: rows } });
  }),
);

r.post(
  '/:id/checkout',
  authenticate,
  authorize('eventee'),
  sensitiveLimiter,
  validate(checkoutSchema),
  asyncHandler(async (req, res) => {
    const event = await Event.findById(req.params.id);
    if (!event || event.status !== 'published') throw notFound('Event');
    if (event.startsAt <= new Date()) throw new AppError(400, 'This event has already started');
    const { quantity, reminders = [] } = req.body as { quantity: number; reminders?: number[] };
    if (event.ticketsSold + quantity > event.capacity) throw new AppError(409, 'Not enough tickets left');

    if (event.price === 0) {
      if (!(await reserveSeats(event._id, quantity))) throw new AppError(409, 'Not enough tickets left');
      const tickets = await issueTickets({ eventId: event._id, eventeeId: new Types.ObjectId(req.user!.id), creatorId: event.creator, quantity });
      await scheduleReminders(event, req.user!.id, event.reminderOffsets, 'creator');
      if (reminders.length) await scheduleReminders(event, req.user!.id, reminders, 'eventee');
      await invalidateEvent(event._id.toString(), event.creator.toString());
      return res.status(201).json({ success: true, data: { free: true, tickets } });
    }

    const reference = `EVF-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const amount = event.price * quantity;
    const payment = await Payment.create({
      reference, event: event._id, eventee: req.user!.id, creator: event.creator, quantity, amount,
      currency: event.currency, customReminderOffsets: reminders,
    });
    const init = await paystack.initialize({
      email: req.user!.email,
      amountKobo: toKobo(amount),
      reference,
      callbackUrl: env.paystack.callbackUrl || undefined,
      metadata: { eventId: event._id.toString(), eventeeId: req.user!.id, quantity },
    });
    res.status(201).json({
      success: true,
      data: { free: false, reference: payment.reference, amount, currency: payment.currency, authorizationUrl: init.authorization_url, accessCode: init.access_code },
    });
  }),
);

async function assertHolder(eventId: string, userId: string) {
  const event = await Event.findById(eventId);
  if (!event) throw notFound('Event');
  const has = await Ticket.exists({ event: event._id, eventee: userId, status: { $ne: 'cancelled' } });
  if (!has) throw forbidden('You need a ticket for this event to manage reminders');
  return event;
}

r.get(
  '/:id/reminders',
  authenticate,
  authorize('eventee'),
  asyncHandler(async (req, res) => {
    const event = await assertHolder(String(req.params.id), req.user!.id);
    const list = await Reminder.find({ event: event._id, user: req.user!.id }).sort({ sendAt: 1 }).lean();
    res.json({ success: true, data: list.map((x) => ({ ...x, label: `${describeOffset(x.offsetMinutes)} before` })) });
  }),
);

r.post(
  '/:id/reminders',
  authenticate,
  authorize('eventee'),
  validate(reminderSchema),
  asyncHandler(async (req, res) => {
    const event = await assertHolder(String(req.params.id), req.user!.id);
    const created = await scheduleReminders(event, req.user!.id, req.body.reminders, 'eventee');
    res.status(201).json({ success: true, data: created, skipped: req.body.reminders.length - created.length });
  }),
);

r.delete(
  '/:id/reminders/:reminderId',
  authenticate,
  authorize('eventee'),
  asyncHandler(async (req, res) => {
    const out = await Reminder.findOneAndUpdate(
      { _id: req.params.reminderId, event: req.params.id, user: req.user!.id, status: 'scheduled' },
      { status: 'cancelled' },
      { new: true },
    );
    if (!out) throw notFound('Reminder');
    res.json({ success: true, data: out });
  }),
);

export default r;

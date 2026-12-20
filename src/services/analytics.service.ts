import { Types } from 'mongoose';
import { Event } from '../models/Event';
import { Payment } from '../models/Payment';
import { Ticket } from '../models/Ticket';
import { cached, cacheKeys } from '../lib/cache';
import { AppError } from '../utils/AppError';

const oid = (id: string) => new Types.ObjectId(id);

async function ticketStats(match: Record<string, unknown>) {
  const [row] = await Ticket.aggregate([
    { $match: { ...match, status: { $ne: 'cancelled' } } },
    {
      $group: {
        _id: null,
        ticketsSold: { $sum: 1 },
        ticketsScanned: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
        buyers: { $addToSet: '$eventee' },
        attendees: { $addToSet: { $cond: [{ $eq: ['$status', 'used'] }, '$eventee', '$$REMOVE'] } },
      },
    },
    {
      $project: {
        _id: 0,
        ticketsSold: 1,
        ticketsScanned: 1,
        uniqueBuyers: { $size: '$buyers' },
        uniqueAttendees: { $size: '$attendees' },
      },
    },
  ]);
  return row ?? { ticketsSold: 0, ticketsScanned: 0, uniqueBuyers: 0, uniqueAttendees: 0 };
}

async function revenue(match: Record<string, unknown>) {
  const [row] = await Payment.aggregate([
    { $match: { ...match, status: 'success' } },
    { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]);
  return { totalRevenue: row?.total ?? 0, successfulPayments: row?.count ?? 0 };
}

export function creatorAnalytics(creatorId: string) {
  return cached(cacheKeys.creatorAnalytics(creatorId), async () => {
    const creator = oid(creatorId);
    const [totals, money, totalEvents, perEvent] = await Promise.all([
      ticketStats({ creator }),
      revenue({ creator }),
      Event.countDocuments({ creator }),
      Ticket.aggregate([
        { $match: { creator, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: '$event',
            ticketsSold: { $sum: 1 },
            ticketsScanned: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
          },
        },
        { $lookup: { from: 'events', localField: '_id', foreignField: '_id', as: 'event' } },
        { $unwind: '$event' },
        {
          $project: {
            _id: 0,
            eventId: '$_id',
            title: '$event.title',
            startsAt: '$event.startsAt',
            ticketsSold: 1,
            ticketsScanned: 1,
          },
        },
        { $sort: { startsAt: -1 } },
      ]),
    ]);
    return { totalEvents, ...totals, totalAttendees: totals.ticketsScanned, ...money, events: perEvent };
  });
}

export async function eventAnalytics(eventId: string, creatorId: string) {
  const event = await Event.findById(eventId).lean();
  if (!event) throw new AppError(404, 'Event not found');
  if (event.creator.toString() !== creatorId) throw new AppError(403, 'You can only view analytics for your own events');

  return cached(cacheKeys.eventAnalytics(eventId), async () => {
    const ev = oid(eventId);
    const [stats, money, salesByDay] = await Promise.all([
      ticketStats({ event: ev }),
      revenue({ event: ev }),
      Ticket.aggregate([
        { $match: { event: ev, status: { $ne: 'cancelled' } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, tickets: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', tickets: 1 } },
      ]),
    ]);
    return {
      eventId,
      title: event.title,
      startsAt: event.startsAt,
      capacity: event.capacity,
      ...stats,
      totalAttendees: stats.ticketsScanned,
      checkInRate: stats.ticketsSold ? +(stats.ticketsScanned / stats.ticketsSold).toFixed(4) : 0,
      fillRate: +(stats.ticketsSold / event.capacity).toFixed(4),
      ...money,
      salesByDay,
    };
  });
}

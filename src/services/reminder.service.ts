import { Types } from 'mongoose';
import { Event, IEvent } from '../models/Event';
import { Reminder } from '../models/Reminder';
import { Ticket } from '../models/Ticket';
import { User } from '../models/User';
import { getMailer } from './mailer.service';

export const MAX_OFFSET_MINUTES = 60 * 24 * 90; // 90 days

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440, weeks: 10080 } as const;
export type ReminderUnit = keyof typeof UNIT_MINUTES;

// e.g. 2 days -> 2880
export function toOffsetMinutes(value: number, unit: ReminderUnit = 'minutes') {
  return Math.round(value * UNIT_MINUTES[unit]);
}

export function describeOffset(min: number) {
  if (min % 10080 === 0) return `${min / 10080} week(s)`;
  if (min % 1440 === 0) return `${min / 1440} day(s)`;
  if (min % 60 === 0) return `${min / 60} hour(s)`;
  return `${min} minute(s)`;
}

export function computeSendAt(startsAt: Date, offsetMinutes: number) {
  return new Date(new Date(startsAt).getTime() - offsetMinutes * 60_000);
}

// offsets already in the past are skipped
export async function scheduleReminders(
  event: Pick<IEvent, '_id' | 'startsAt'>,
  userId: Types.ObjectId | string,
  offsets: number[],
  source: 'creator' | 'eventee',
  now = new Date(),
) {
  const unique = [...new Set(offsets)].filter((o) => o > 0 && o <= MAX_OFFSET_MINUTES);
  const created = [];
  for (const offsetMinutes of unique) {
    const sendAt = computeSendAt(event.startsAt, offsetMinutes);
    if (sendAt <= now) continue;
    const r = await Reminder.findOneAndUpdate(
      { event: event._id, user: userId, offsetMinutes },
      // eventee's own reminder beats the creator default
      source === 'eventee'
        ? { $set: { sendAt, status: 'scheduled', source: 'eventee' } }
        : { $set: { sendAt, status: 'scheduled' }, $setOnInsert: { source: 'creator' } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    created.push(r);
  }
  return created;
}

// event time/defaults changed: rebuild creator reminders, recompute sendAt for the rest
export async function rescheduleEventReminders(eventId: Types.ObjectId | string) {
  const event = await Event.findById(eventId);
  if (!event) return;
  await Reminder.deleteMany({ event: event._id, source: 'creator', status: 'scheduled' });
  const own = await Reminder.find({ event: event._id, source: 'eventee', status: { $in: ['scheduled', 'sent'] } });
  for (const r of own) {
    r.sendAt = computeSendAt(event.startsAt, r.offsetMinutes);
    r.status = r.sendAt > new Date() ? 'scheduled' : 'cancelled';
    await r.save();
  }
  const holders: Types.ObjectId[] = await Ticket.distinct('eventee', { event: event._id, status: { $ne: 'cancelled' } });
  for (const userId of holders) await scheduleReminders(event, userId, event.reminderOffsets, 'creator');
}

export async function cancelEventReminders(eventId: Types.ObjectId | string) {
  await Reminder.updateMany({ event: eventId, status: 'scheduled' }, { status: 'cancelled' });
}

export async function processDueReminders(now = new Date(), batch = 100) {
  let sent = 0;
  for (let i = 0; i < batch; i++) {
    const r = await Reminder.findOneAndUpdate(
      { status: 'scheduled', sendAt: { $lte: now } },
      { status: 'sending' },
      { sort: { sendAt: 1 }, new: true },
    );
    if (!r) break;
    try {
      const [event, user] = await Promise.all([Event.findById(r.event), User.findById(r.user)]);
      if (!event || !user || event.status === 'cancelled') {
        r.status = 'cancelled';
      } else {
        await getMailer().send({
          to: user.email,
          subject: `Reminder: ${event.title} starts in ${describeOffset(r.offsetMinutes)}`,
          html: `<p>Hi ${user.name},</p><p><b>${event.title}</b> starts on ${event.startsAt.toUTCString()} at ${event.venue}.</p><p>Have your ticket QR code ready at the entrance.</p>`,
        });
        r.status = 'sent';
        r.sentAt = new Date();
        sent++;
      }
    } catch (e) {
      r.status = 'failed';
      r.error = (e as Error).message;
    }
    await r.save();
  }
  return sent;
}

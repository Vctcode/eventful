import { z } from 'zod';
import { MAX_OFFSET_MINUTES, toOffsetMinutes } from '../services/reminder.service';

// minutes (1440) or { value: 1, unit: 'days' }
export const reminderInput = z
  .union([
    z.number().int().positive(),
    z.object({ value: z.number().positive(), unit: z.enum(['minutes', 'hours', 'days', 'weeks']) }),
  ])
  .transform((r) => (typeof r === 'number' ? r : toOffsetMinutes(r.value, r.unit)))
  .refine((m) => m >= 1 && m <= MAX_OFFSET_MINUTES, { message: 'Reminder must be between 1 minute and 90 days before the event' });

export const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['creator', 'eventee']),
});

export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

const eventBase = z.object({
  title: z.string().min(3).max(150),
  description: z.string().max(5000).optional(),
  category: z.enum(['concert', 'theater', 'sports', 'culture', 'conference', 'other']).optional(),
  venue: z.string().min(2).max(300),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional(),
  price: z.number().min(0),
  capacity: z.number().int().min(1),
  coverImage: z.string().url().optional(),
  reminders: z.array(reminderInput).max(10).optional(),
});

export const createEventSchema = eventBase
  .refine((e) => e.startsAt.getTime() > Date.now(), { message: 'startsAt must be in the future', path: ['startsAt'] })
  .refine((e) => !e.endsAt || e.endsAt > e.startsAt, { message: 'endsAt must be after startsAt', path: ['endsAt'] });

export const updateEventSchema = eventBase.partial().refine((e) => Object.keys(e).length > 0, { message: 'Nothing to update' });

export const listEventsQuery = z.object({
  q: z.string().optional(),
  category: z.enum(['concert', 'theater', 'sports', 'culture', 'conference', 'other']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  includePast: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const checkoutSchema = z.object({
  quantity: z.number().int().min(1).max(10).default(1),
  reminders: z.array(reminderInput).max(10).optional(),
});

export const reminderSchema = z.object({ reminders: z.array(reminderInput).min(1).max(10) });

export const scanSchema = z.object({ qr: z.string().min(10), eventId: z.string().optional() });

export const paymentsQuery = z.object({
  eventId: z.string().optional(),
  status: z.enum(['pending', 'success', 'failed', 'abandoned']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';

const base = { standardHeaders: 'draft-7' as const, legacyHeaders: false };

export const apiLimiter = rateLimit({
  ...base,
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.max,
  message: { success: false, message: 'Too many requests, please try again later.' },
});

// tighter on login/register to slow down brute force
export const authLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: env.isTest ? 10000 : 20,
  message: { success: false, message: 'Too many auth attempts, please try again in 15 minutes.' },
});

export const sensitiveLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: env.isTest ? 10000 : 30,
  message: { success: false, message: 'Slow down — too many requests.' },
});

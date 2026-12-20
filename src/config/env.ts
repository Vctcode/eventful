import dotenv from 'dotenv';
dotenv.config({ quiet: true });

const num = (v: string | undefined, d: number) => (v && !isNaN(Number(v)) ? Number(v) : d);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isTest: process.env.NODE_ENV === 'test',
  port: num(process.env.PORT, 4000),
  appUrl: process.env.APP_URL ?? 'http://localhost:4000',
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:3000',
  mongoUri: process.env.MONGO_URI ?? 'mongodb://localhost:27017/eventful',
  dnsServers: (process.env.DNS_SERVERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  redisUrl: process.env.REDIS_URL ?? '',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  ticketSecret: process.env.TICKET_SECRET ?? 'dev-ticket-secret',
  paystack: {
    secretKey: process.env.PAYSTACK_SECRET_KEY ?? '',
    baseUrl: process.env.PAYSTACK_BASE_URL ?? 'https://api.paystack.co',
    callbackUrl: process.env.PAYSTACK_CALLBACK_URL ?? '',
  },
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.MAIL_FROM ?? 'Eventful <no-reply@eventful.app>',
  },
  rateLimit: {
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    max: num(process.env.RATE_LIMIT_MAX, 300),
  },
  cacheTtl: num(process.env.CACHE_TTL_SECONDS, 60),
};

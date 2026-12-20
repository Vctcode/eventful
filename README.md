# Eventful API

Eventful is a ticketing backend for event creators and eventees. It is built with **Node.js + TypeScript**, Express, MongoDB, Redis and Paystack.

| Requirement | How it's met |
|---|---|
| Auth & roles | JWT auth with `creator` and `eventee` roles. Creators see their events, who applied, payments and analytics. Eventees browse, buy, see what they're attending and hold tickets. |
| QR codes | Every ticket gets a QR (PNG data URL + `/tickets/:id/qr.png`). The QR text is **HMAC-signed** (`EVT1.<code>.<sig>`), so forged codes are rejected before any DB lookup. `POST /tickets/scan` admits a ticket **once**, using an atomic update, so two gates can't both admit it. |
| Shareability | Share links for X, Facebook, LinkedIn, WhatsApp, Telegram and email on every event. `/share/events/:id` serves Open Graph tags so links show a proper preview on social media. |
| Notifications | Creators set default reminders on the event. Eventees add their own at checkout or later. Reminders can be given as minutes or as `{ value, unit }` in minutes, hours, days or weeks, up to 90 days ahead. Moving the event reschedules everyone's reminders. A cron worker sends due reminders by email (SMTP, or console in dev). |
| Analytics | All-time and per-event figures: tickets sold, attendees (scanned QR), unique buyers vs. attendees, check-in rate, fill rate, revenue and sales by day. |
| Payments | Paystack: initialise → redirect → verify, plus a signed **webhook** (HMAC-SHA512 over the raw body). Fulfilment is **idempotent**: verify and webhook racing each other still issue tickets only once. Seats are reserved atomically against capacity. Creators get paginated payment details with a status summary. |
| Cache layer | Read-through cache (`src/lib/cache.ts`) on Redis, falling back to in-memory when `REDIS_URL` is empty. Caches event lists, event details and analytics. Writes invalidate the affected keys. |
| Tests | 32 tests: unit tests plus integration tests (Jest + Supertest + mongodb-memory-server). Paystack and email are faked. |
| Rate limiting | Global API limit, a strict auth limiter (brute force), and a tighter limit on checkout and scan. |
| API docs | Swagger UI at `/docs`. Raw spec at `/docs.json` and `docs/openapi.json` (import into Postman). |

## Quick start

```bash
cp .env.example .env          # add your Paystack test secret key
npm install
npm run dev                   # http://localhost:4000/docs
```

You need MongoDB running locally (or set `MONGO_URI`). Redis is optional: leave `REDIS_URL` empty to use the in-memory cache.

```bash
npm test                 # all tests (first run downloads a MongoDB 8.0 test binary)
npm run test:unit
npm run test:integration
npm run build && npm start
npm run docs:export      # regenerate docs/openapi.json
```

## Purchase flow

1. Eventee calls `POST /api/v1/events/:id/checkout` with `{ "quantity": 2, "reminders": [{ "value": 3, "unit": "hours" }] }`.
   - **Free event:** tickets come back immediately.
   - **Paid event:** the response has `authorizationUrl`. The eventee pays on Paystack and is redirected to `PAYSTACK_CALLBACK_URL?reference=...`.
2. The frontend calls `GET /api/v1/payments/verify/:reference` and gets tickets with QR codes.
3. Paystack also calls `POST /api/v1/payments/webhook`. Set this URL in your Paystack dashboard. It is safe if it arrives first, second or twice.
4. At the door, the creator scans the QR and sends its text to `POST /api/v1/tickets/scan`.

## Main endpoints (`/api/v1`)

- **Auth:** `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- **Events:** `GET /events` (search/filter/paginate, public), `GET /events/:id`, `POST /events`, `PATCH /events/:id`, `DELETE /events/:id` (cancel), `GET /events/mine`, `GET /events/attending`, `GET /events/:id/attendees`, `GET /events/:id/share`
- **Reminders:** `GET|POST /events/:id/reminders`, `DELETE /events/:id/reminders/:reminderId`
- **Tickets:** `GET /tickets/mine`, `GET /tickets/:id`, `GET /tickets/:id/qr.png`, `POST /tickets/scan`
- **Payments:** `POST /events/:id/checkout`, `GET /payments/verify/:reference`, `POST /payments/webhook`, `GET /payments` (creator), `GET /payments/mine` (eventee)
- **Analytics:** `GET /analytics/overview`, `GET /analytics/events/:id`

## Project structure

```
src/
  app.ts, server.ts
  config/      env + MongoDB connection
  lib/cache.ts Redis / in-memory cache, read-through helper, invalidation
  middleware/  auth (JWT + roles), validation (zod), rate limits, errors
  models/      User, Event, Ticket, Payment, Reminder
  services/    paystack, qr, share, reminder, ticket (fulfilment + scan), analytics, mailer
  routes/      auth, events, tickets, payments, analytics, share + zod schemas
  jobs/        reminder cron (every minute)
  docs/        OpenAPI spec
tests/
  unit/        qr, reminders, cache, share + paystack signature
  integration/ auth & events, payments & tickets, reminders & analytics
```

## Notes

- Amounts are stored in Naira and sent to Paystack in kobo. Verify and webhook both check that the amount paid covers the price.
- If an event sells out while someone is paying, their payment is marked failed with a "refund required" note. Refunds aren't automated.
- Tests need the `--experimental-vm-modules` flag (already in the npm scripts). MongoDB driver v7 uses a dynamic import that Jest otherwise blocks.
- For several API instances, point `express-rate-limit` at a Redis store (`rate-limit-redis`) so limits are shared.

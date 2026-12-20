const bearer = [{ bearerAuth: [] }];
const id = (name = 'id', desc = 'Object id') => ({ name, in: 'path', required: true, schema: { type: 'string' }, description: desc });
const ok = (desc = 'OK') => ({ description: desc });
const json = (schema: object, example?: object) => ({ content: { 'application/json': { schema, ...(example ? { example } : {}) } } });

const Reminder = {
  oneOf: [
    { type: 'integer', description: 'Minutes before the event', example: 1440 },
    {
      type: 'object',
      required: ['value', 'unit'],
      properties: { value: { type: 'number', example: 1 }, unit: { type: 'string', enum: ['minutes', 'hours', 'days', 'weeks'] } },
    },
  ],
};

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Eventful API',
    version: '1.0.0',
    description:
      'Ticketing API for creators and eventees: auth, events, Paystack payments, QR tickets, reminders, sharing and analytics. ' +
      'All /api/v1 routes are rate limited. Responses are `{ success, data }` or `{ success:false, message, details }`.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Reminder,
      Event: {
        type: 'object',
        properties: {
          _id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' },
          category: { type: 'string', enum: ['concert', 'theater', 'sports', 'culture', 'conference', 'other'] },
          venue: { type: 'string' }, startsAt: { type: 'string', format: 'date-time' }, endsAt: { type: 'string', format: 'date-time' },
          price: { type: 'number', description: 'Naira; 0 = free' }, capacity: { type: 'integer' }, ticketsSold: { type: 'integer' },
          reminderOffsets: { type: 'array', items: { type: 'integer' }, description: 'Default reminders, minutes before start' },
          status: { type: 'string', enum: ['published', 'cancelled'] },
        },
      },
      EventInput: {
        type: 'object',
        required: ['title', 'venue', 'startsAt', 'price', 'capacity'],
        properties: {
          title: { type: 'string' }, description: { type: 'string' }, category: { type: 'string' }, venue: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' }, endsAt: { type: 'string', format: 'date-time' },
          price: { type: 'number' }, capacity: { type: 'integer' }, coverImage: { type: 'string', format: 'uri' },
          reminders: { type: 'array', items: { $ref: '#/components/schemas/Reminder' } },
        },
        example: {
          title: 'Afrobeats Live Lagos', venue: 'Eko Convention Centre', category: 'concert',
          startsAt: '2027-03-01T18:00:00Z', price: 15000, capacity: 500,
          reminders: [{ value: 1, unit: 'weeks' }, { value: 1, unit: 'days' }, 120],
        },
      },
      Ticket: {
        type: 'object',
        properties: {
          _id: { type: 'string' }, code: { type: 'string' }, event: { type: 'string' }, eventee: { type: 'string' },
          qrCode: { type: 'string', description: 'PNG data URL' }, status: { type: 'string', enum: ['valid', 'used', 'cancelled'] },
          scannedAt: { type: 'string', format: 'date-time' },
        },
      },
      Error: { type: 'object', properties: { success: { type: 'boolean', example: false }, message: { type: 'string' }, details: {} } },
    },
  },
  tags: [
    { name: 'Auth' }, { name: 'Events' }, { name: 'Tickets & QR' }, { name: 'Reminders' },
    { name: 'Payments' }, { name: 'Analytics' }, { name: 'Sharing' },
  ],
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Register as a creator or eventee',
        requestBody: json(
          { type: 'object', required: ['name', 'email', 'password', 'role'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string', minLength: 8 }, role: { type: 'string', enum: ['creator', 'eventee'] } } },
          { name: 'Ada Obi', email: 'ada@example.com', password: 'password123', role: 'creator' },
        ),
        responses: { 201: ok('User and JWT'), 409: ok('Email taken'), 429: ok('Rate limited') },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Log in',
        requestBody: json({ type: 'object', properties: { email: { type: 'string' }, password: { type: 'string' } } }, { email: 'ada@example.com', password: 'password123' }),
        responses: { 200: ok('User and JWT'), 401: ok('Bad credentials') },
      },
    },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Current user', security: bearer, responses: { 200: ok() } } },

    '/events': {
      get: {
        tags: ['Events'], summary: 'Browse upcoming events (public, cached)',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Full-text search' },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'includePast', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { 200: ok('Paginated events') },
      },
      post: {
        tags: ['Events'], summary: 'Create an event (creator). Set default reminders here.', security: bearer,
        requestBody: json({ $ref: '#/components/schemas/EventInput' }),
        responses: { 201: ok('Event with share links'), 400: ok('Validation'), 403: ok('Not a creator') },
      },
    },
    '/events/mine': { get: { tags: ['Events'], summary: 'Events I created (creator)', security: bearer, responses: { 200: ok() } } },
    '/events/attending': { get: { tags: ['Events'], summary: 'Events I hold tickets for (eventee)', security: bearer, responses: { 200: ok() } } },
    '/events/{id}': {
      get: { tags: ['Events'], summary: 'Event details (public, cached) incl. share links', parameters: [id()], responses: { 200: ok(), 404: ok() } },
      patch: {
        tags: ['Events'], summary: 'Update my event. Changing startsAt or reminders reschedules everyone’s reminders.', security: bearer, parameters: [id()],
        requestBody: json({ $ref: '#/components/schemas/EventInput' }), responses: { 200: ok(), 403: ok() },
      },
      delete: { tags: ['Events'], summary: 'Cancel my event', security: bearer, parameters: [id()], responses: { 200: ok() } },
    },
    '/events/{id}/attendees': {
      get: { tags: ['Events'], summary: 'Eventees who applied/bought tickets for my event', security: bearer, parameters: [id()], responses: { 200: ok() } },
    },
    '/events/{id}/checkout': {
      post: {
        tags: ['Payments'], summary: 'Buy tickets (eventee). Paid → Paystack authorizationUrl; free → tickets immediately.', security: bearer, parameters: [id()],
        requestBody: json(
          { type: 'object', properties: { quantity: { type: 'integer', default: 1, maximum: 10 }, reminders: { type: 'array', items: { $ref: '#/components/schemas/Reminder' } } } },
          { quantity: 2, reminders: [{ value: 3, unit: 'hours' }] },
        ),
        responses: { 201: ok(), 409: ok('Sold out') },
      },
    },
    '/events/{id}/reminders': {
      get: { tags: ['Reminders'], summary: 'My reminders for this event (eventee)', security: bearer, parameters: [id()], responses: { 200: ok() } },
      post: {
        tags: ['Reminders'], summary: 'Add my own reminders (eventee, must hold a ticket)', security: bearer, parameters: [id()],
        requestBody: json({ type: 'object', properties: { reminders: { type: 'array', items: { $ref: '#/components/schemas/Reminder' } } } }, { reminders: [{ value: 2, unit: 'days' }, 30] }),
        responses: { 201: ok() },
      },
    },
    '/events/{id}/reminders/{reminderId}': {
      delete: { tags: ['Reminders'], summary: 'Cancel one of my reminders', security: bearer, parameters: [id(), id('reminderId')], responses: { 200: ok() } },
    },
    '/events/{id}/share': { get: { tags: ['Sharing'], summary: 'Share links for X, Facebook, LinkedIn, WhatsApp, Telegram, email', parameters: [id()], responses: { 200: ok() } } },

    '/tickets/mine': { get: { tags: ['Tickets & QR'], summary: 'My tickets with QR codes (eventee)', security: bearer, responses: { 200: ok() } } },
    '/tickets/{id}': { get: { tags: ['Tickets & QR'], summary: 'Ticket details (owner or event creator)', security: bearer, parameters: [id()], responses: { 200: ok() } } },
    '/tickets/{id}/qr.png': { get: { tags: ['Tickets & QR'], summary: 'QR code as PNG', security: bearer, parameters: [id()], responses: { 200: { description: 'PNG', content: { 'image/png': {} } } } } },
    '/tickets/scan': {
      post: {
        tags: ['Tickets & QR'], summary: 'Verify a scanned QR at the door (creator). Marks ticket used.', security: bearer,
        requestBody: json({ type: 'object', required: ['qr'], properties: { qr: { type: 'string', description: 'Raw text read from the QR' }, eventId: { type: 'string' } } }),
        responses: { 200: ok('Valid — entry granted'), 400: ok('Tampered QR'), 403: ok('Not your event'), 409: ok('Already used') },
      },
    },

    '/payments/verify/{reference}': {
      get: { tags: ['Payments'], summary: 'Verify a Paystack transaction and get tickets (idempotent)', security: bearer, parameters: [id('reference', 'Payment reference')], responses: { 200: ok() } },
    },
    '/payments/webhook': {
      post: { tags: ['Payments'], summary: 'Paystack webhook (x-paystack-signature HMAC-SHA512)', responses: { 200: ok(), 401: ok('Bad signature') } },
    },
    '/payments': {
      get: {
        tags: ['Payments'], summary: 'Payment details across my events (creator) with status summary', security: bearer,
        parameters: [
          { name: 'eventId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'success', 'failed', 'abandoned'] } },
          { name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } },
        ],
        responses: { 200: ok() },
      },
    },
    '/payments/mine': { get: { tags: ['Payments'], summary: 'My payment history (eventee)', security: bearer, responses: { 200: ok() } } },

    '/analytics/overview': {
      get: { tags: ['Analytics'], summary: 'All-time: events, tickets sold, attendees (scanned), unique buyers, revenue, per-event breakdown', security: bearer, responses: { 200: ok() } },
    },
    '/analytics/events/{id}': {
      get: { tags: ['Analytics'], summary: 'One event: tickets sold, scanned, buyers vs attendees, check-in & fill rate, revenue, sales by day', security: bearer, parameters: [id()], responses: { 200: ok() } },
    },
  },
};

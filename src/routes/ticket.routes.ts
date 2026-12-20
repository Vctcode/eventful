import { Router } from 'express';
import { Ticket } from '../models/Ticket';
import { authenticate, authorize } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { asyncHandler } from '../utils/asyncHandler';
import { forbidden, notFound } from '../utils/AppError';
import { scanTicket } from '../services/ticket.service';
import { scanSchema } from './schemas';

const r = Router();

r.get(
  '/mine',
  authenticate,
  authorize('eventee'),
  asyncHandler(async (req, res) => {
    const tickets = await Ticket.find({ eventee: req.user!.id })
      .sort({ createdAt: -1 })
      .populate('event', 'title venue startsAt status')
      .lean();
    res.json({ success: true, data: tickets });
  }),
);

async function viewableTicket(id: string, userId: string) {
  const t = await Ticket.findById(id).populate('event', 'title venue startsAt status');
  if (!t) throw notFound('Ticket');
  if (t.eventee.toString() !== userId && t.creator.toString() !== userId) throw forbidden();
  return t;
}

r.get(
  '/:id',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await viewableTicket(String(req.params.id), req.user!.id) });
  }),
);

r.get(
  '/:id/qr.png',
  authenticate,
  asyncHandler(async (req, res) => {
    const t = await viewableTicket(String(req.params.id), req.user!.id);
    const png = Buffer.from(t.qrCode.split(',')[1], 'base64');
    res.type('png').send(png);
  }),
);

r.post(
  '/scan',
  authenticate,
  authorize('creator'),
  sensitiveLimiter,
  validate(scanSchema),
  asyncHandler(async (req, res) => {
    const result = await scanTicket(req.body.qr, req.user!.id, req.body.eventId);
    res.json({ success: true, message: 'Ticket valid — entry granted', data: result });
  }),
);

export default r;

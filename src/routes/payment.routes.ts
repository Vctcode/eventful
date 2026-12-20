import { Router, Request } from 'express';
import { Types } from 'mongoose';
import { Payment } from '../models/Payment';
import { authenticate, authorize } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError, forbidden, notFound } from '../utils/AppError';
import { isValidPaystackSignature, paystack, toKobo } from '../services/paystack.service';
import { fulfillPayment } from '../services/ticket.service';
import { paymentsQuery } from './schemas';

const r = Router();

// safe to call more than once, tickets only get issued once
r.get(
  '/verify/:reference',
  authenticate,
  asyncHandler(async (req, res) => {
    const reference = String(req.params.reference);
    const payment = await Payment.findOne({ reference });
    if (!payment) throw notFound('Payment');
    if (payment.eventee.toString() !== req.user!.id) throw forbidden();

    if (payment.status === 'pending') {
      const tx = await paystack.verify(reference);
      if (tx.status === 'success') {
        if (tx.amount < toKobo(payment.amount)) throw new AppError(400, 'Amount paid is less than the ticket price');
        const out = await fulfillPayment(reference, { channel: tx.channel, paidAt: tx.paid_at ? new Date(tx.paid_at) : undefined, raw: tx });
        return res.json({ success: true, data: { status: 'success', payment: out.payment, tickets: out.tickets } });
      }
      if (tx.status === 'failed' || tx.status === 'abandoned') {
        payment.status = tx.status;
        payment.paystackResponse = tx;
        await payment.save();
      }
      return res.json({ success: true, data: { status: payment.status === 'pending' ? tx.status : payment.status, payment } });
    }
    const out = await fulfillPayment(reference).catch(() => null);
    res.json({ success: true, data: { status: payment.status, payment, tickets: out?.tickets ?? [] } });
  }),
);

// needs the raw body for the HMAC (see app.ts)
r.post(
  '/webhook',
  asyncHandler(async (req: Request, res) => {
    const raw = req.body as Buffer;
    if (!isValidPaystackSignature(raw, req.header('x-paystack-signature'))) {
      return res.status(401).json({ success: false, message: 'Invalid signature' });
    }
    const evt = JSON.parse(raw.toString('utf8')) as { event: string; data: { reference: string; amount: number; channel?: string; paid_at?: string } };
    if (evt.event === 'charge.success') {
      const payment = await Payment.findOne({ reference: evt.data.reference });
      if (payment && payment.status === 'pending' && evt.data.amount >= toKobo(payment.amount)) {
        await fulfillPayment(evt.data.reference, {
          channel: evt.data.channel,
          paidAt: evt.data.paid_at ? new Date(evt.data.paid_at) : undefined,
          raw: evt.data,
        }).catch(() => undefined);
      }
    }
    res.sendStatus(200); // ack fast or Paystack keeps retrying
  }),
);

r.get(
  '/',
  authenticate,
  authorize('creator'),
  validate(paymentsQuery, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as { eventId?: string; status?: string; page: number; limit: number };
    const filter: Record<string, unknown> = { creator: new Types.ObjectId(req.user!.id) };
    if (q.eventId) filter.event = new Types.ObjectId(q.eventId);
    if (q.status) filter.status = q.status;
    const [items, total, summary] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .select('-paystackResponse')
        .populate('event', 'title startsAt')
        .populate('eventee', 'name email')
        .lean(),
      Payment.countDocuments(filter),
      Payment.aggregate([
        { $match: filter },
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      ]),
    ]);
    res.json({
      success: true,
      data: {
        items,
        page: q.page,
        limit: q.limit,
        total,
        summary: Object.fromEntries(summary.map((s) => [s._id, { count: s.count, amount: s.amount }])),
      },
    });
  }),
);

r.get(
  '/mine',
  authenticate,
  authorize('eventee'),
  asyncHandler(async (req, res) => {
    const items = await Payment.find({ eventee: req.user!.id }).sort({ createdAt: -1 }).select('-paystackResponse').populate('event', 'title startsAt').lean();
    res.json({ success: true, data: items });
  }),
);

export default r;

import { Types } from 'mongoose';
import { Event } from '../models/Event';
import { Payment, IPayment } from '../models/Payment';
import { Ticket } from '../models/Ticket';
import { invalidateEvent } from '../lib/cache';
import { generateQrDataUrl, generateTicketCode, parseQrPayload } from './qr.service';
import { scheduleReminders } from './reminder.service';
import { AppError } from '../utils/AppError';

export async function issueTickets(opts: {
  eventId: Types.ObjectId;
  eventeeId: Types.ObjectId;
  creatorId: Types.ObjectId;
  quantity: number;
  paymentId?: Types.ObjectId;
}) {
  const tickets = [];
  for (let i = 0; i < opts.quantity; i++) {
    const code = generateTicketCode();
    tickets.push({
      code,
      event: opts.eventId,
      eventee: opts.eventeeId,
      creator: opts.creatorId,
      payment: opts.paymentId,
      qrCode: await generateQrDataUrl(code),
    });
  }
  return Ticket.insertMany(tickets);
}

export async function reserveSeats(eventId: Types.ObjectId, quantity: number) {
  const res = await Event.updateOne(
    { _id: eventId, status: 'published', $expr: { $lte: [{ $add: ['$ticketsSold', quantity] }, '$capacity'] } },
    { $inc: { ticketsSold: quantity } },
  );
  return res.modifiedCount === 1;
}

// pending -> success flip is atomic, so verify and webhook can't both issue tickets
export async function fulfillPayment(
  reference: string,
  info: { channel?: string; paidAt?: Date; raw?: unknown } = {},
): Promise<{ payment: IPayment; tickets: unknown[]; alreadyProcessed: boolean }> {
  const payment = await Payment.findOneAndUpdate(
    { reference, status: 'pending' },
    { status: 'success', channel: info.channel, paidAt: info.paidAt ?? new Date(), paystackResponse: info.raw },
    { new: true },
  );
  if (!payment) {
    const existing = await Payment.findOne({ reference });
    if (!existing) throw new AppError(404, 'Payment not found');
    const tickets = await Ticket.find({ payment: existing._id }).select('-__v');
    return { payment: existing, tickets, alreadyProcessed: true };
  }

  const event = await Event.findById(payment.event);
  if (!event) throw new AppError(404, 'Event not found');

  const ok = await reserveSeats(event._id, payment.quantity);
  if (!ok) {
    payment.status = 'failed';
    payment.paystackResponse = { ...(info.raw as object), note: 'Event sold out after payment — refund required' };
    await payment.save();
    throw new AppError(409, 'Event sold out while you were paying. Your payment will be refunded.');
  }

  const tickets = await issueTickets({
    eventId: event._id,
    eventeeId: payment.eventee,
    creatorId: payment.creator,
    quantity: payment.quantity,
    paymentId: payment._id,
  });

  await scheduleReminders(event, payment.eventee, event.reminderOffsets, 'creator');
  if (payment.customReminderOffsets.length) {
    await scheduleReminders(event, payment.eventee, payment.customReminderOffsets, 'eventee');
  }
  await invalidateEvent(event._id.toString(), event.creator.toString());
  return { payment, tickets, alreadyProcessed: false };
}

export async function scanTicket(qrPayload: string, scannerId: string, eventId?: string) {
  const code = parseQrPayload(qrPayload);
  if (!code) throw new AppError(400, 'Invalid or tampered QR code');

  const ticket = await Ticket.findOne({ code }).populate('event', 'title startsAt venue creator').populate('eventee', 'name email');
  if (!ticket) throw new AppError(404, 'Ticket not found');
  if (ticket.creator.toString() !== scannerId) throw new AppError(403, 'This ticket belongs to another creator’s event');
  const evId = (ticket.event as unknown as { _id: Types.ObjectId })._id.toString();
  if (eventId && evId !== eventId) throw new AppError(400, 'This ticket is for a different event');
  if (ticket.status === 'cancelled') throw new AppError(410, 'Ticket has been cancelled');
  if (ticket.status === 'used') {
    throw new AppError(409, 'Ticket already used', { scannedAt: ticket.scannedAt });
  }

  // atomic so two gates can't both admit the same ticket
  const updated = await Ticket.findOneAndUpdate(
    { _id: ticket._id, status: 'valid' },
    { status: 'used', scannedAt: new Date(), scannedBy: scannerId },
    { new: true },
  );
  if (!updated) throw new AppError(409, 'Ticket already used');
  await invalidateEvent(evId, scannerId);
  return { valid: true, ticketId: updated._id, scannedAt: updated.scannedAt, event: ticket.event, eventee: ticket.eventee };
}

import { Schema, model, Types } from 'mongoose';

export interface IPayment {
  _id: Types.ObjectId;
  reference: string;
  event: Types.ObjectId;
  eventee: Types.ObjectId;
  creator: Types.ObjectId;
  quantity: number;
  amount: number; // Naira
  currency: string;
  status: 'pending' | 'success' | 'failed' | 'abandoned';
  channel?: string;
  paidAt?: Date;
  // reminders picked at checkout, in minutes before start
  customReminderOffsets: number[];
  paystackResponse?: unknown;
  createdAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    reference: { type: String, required: true, unique: true },
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    eventee: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    quantity: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    status: { type: String, enum: ['pending', 'success', 'failed', 'abandoned'], default: 'pending' },
    channel: String,
    paidAt: Date,
    customReminderOffsets: { type: [Number], default: [] },
    paystackResponse: Schema.Types.Mixed,
  },
  { timestamps: true },
);

export const Payment = model<IPayment>('Payment', paymentSchema);

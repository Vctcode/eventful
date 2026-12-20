import { Schema, model, Types } from 'mongoose';

export interface ITicket {
  _id: Types.ObjectId;
  code: string; // unique ticket code embedded in the QR
  event: Types.ObjectId;
  eventee: Types.ObjectId;
  creator: Types.ObjectId;
  payment?: Types.ObjectId;
  qrCode: string; // data URL (PNG)
  status: 'valid' | 'used' | 'cancelled';
  scannedAt?: Date;
  scannedBy?: Types.ObjectId;
  createdAt: Date;
}

const ticketSchema = new Schema<ITicket>(
  {
    code: { type: String, required: true, unique: true },
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    eventee: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
    qrCode: { type: String, required: true },
    status: { type: String, enum: ['valid', 'used', 'cancelled'], default: 'valid' },
    scannedAt: Date,
    scannedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export const Ticket = model<ITicket>('Ticket', ticketSchema);

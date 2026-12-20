import { Schema, model, Types } from 'mongoose';

export interface IReminder {
  _id: Types.ObjectId;
  event: Types.ObjectId;
  user: Types.ObjectId;
  offsetMinutes: number;
  sendAt: Date;
  source: 'creator' | 'eventee';
  channel: 'email';
  status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled';
  sentAt?: Date;
  error?: string;
}

const reminderSchema = new Schema<IReminder>(
  {
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    offsetMinutes: { type: Number, required: true, min: 1 },
    sendAt: { type: Date, required: true },
    source: { type: String, enum: ['creator', 'eventee'], required: true },
    channel: { type: String, enum: ['email'], default: 'email' },
    status: { type: String, enum: ['scheduled', 'sending', 'sent', 'failed', 'cancelled'], default: 'scheduled' },
    sentAt: Date,
    error: String,
  },
  { timestamps: true },
);

reminderSchema.index({ status: 1, sendAt: 1 });
// no duplicate reminders per user/event/offset
reminderSchema.index({ event: 1, user: 1, offsetMinutes: 1 }, { unique: true });

export const Reminder = model<IReminder>('Reminder', reminderSchema);

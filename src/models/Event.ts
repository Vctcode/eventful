import { Schema, model, Types } from 'mongoose';

export type EventCategory = 'concert' | 'theater' | 'sports' | 'culture' | 'conference' | 'other';

export interface IEvent {
  _id: Types.ObjectId;
  creator: Types.ObjectId;
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  startsAt: Date;
  endsAt?: Date;
  price: number; // Naira, 0 = free
  currency: string;
  capacity: number;
  ticketsSold: number;
  coverImage?: string;
  // minutes before start, e.g. 1440 = 1 day
  reminderOffsets: number[];
  status: 'published' | 'cancelled';
  createdAt: Date;
}

const eventSchema = new Schema<IEvent>(
  {
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    category: {
      type: String,
      enum: ['concert', 'theater', 'sports', 'culture', 'conference', 'other'],
      default: 'other',
    },
    venue: { type: String, required: true },
    startsAt: { type: Date, required: true, index: true },
    endsAt: Date,
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    capacity: { type: Number, required: true, min: 1 },
    ticketsSold: { type: Number, default: 0 },
    coverImage: String,
    reminderOffsets: { type: [Number], default: [1440] },
    status: { type: String, enum: ['published', 'cancelled'], default: 'published' },
  },
  { timestamps: true },
);

eventSchema.index({ title: 'text', description: 'text', venue: 'text' });

export const Event = model<IEvent>('Event', eventSchema);

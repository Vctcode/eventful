import { Schema, model, Types } from 'mongoose';
import bcrypt from 'bcryptjs';

export type Role = 'creator' | 'eventee';

export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password: string;
  role: Role;
  createdAt: Date;
  comparePassword(pw: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ['creator', 'eventee'], required: true },
  },
  { timestamps: true },
);

userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function (pw: string) {
  return bcrypt.compare(pw, this.password);
};

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    const out = ret as unknown as Record<string, unknown>;
    delete out.password;
    delete out.__v;
    return out;
  },
});

export const User = model<IUser>('User', userSchema);

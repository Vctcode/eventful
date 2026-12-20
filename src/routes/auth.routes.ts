import { Router } from 'express';
import { User } from '../models/User';
import { authenticate, signToken } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { authLimiter } from '../middleware/rateLimit';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/AppError';
import { loginSchema, registerSchema } from './schemas';

const r = Router();

r.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    if (await User.exists({ email: req.body.email })) throw new AppError(409, 'Email already registered');
    const user = await User.create(req.body);
    const token = signToken({ id: user._id.toString(), role: user.role, email: user.email });
    res.status(201).json({ success: true, data: { user, token } });
  }),
);

r.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({ email: req.body.email }).select('+password');
    if (!user || !(await user.comparePassword(req.body.password))) throw new AppError(401, 'Invalid email or password');
    const token = signToken({ id: user._id.toString(), role: user.role, email: user.email });
    res.json({ success: true, data: { user, token } });
  }),
);

r.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user!.id);
    if (!user) throw new AppError(404, 'User not found');
    res.json({ success: true, data: user });
  }),
);

export default r;

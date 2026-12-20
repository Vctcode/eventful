import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';
import { creatorAnalytics, eventAnalytics } from '../services/analytics.service';

const r = Router();
r.use(authenticate, authorize('creator'));

r.get('/overview', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await creatorAnalytics(req.user!.id) });
}));

r.get('/events/:id', asyncHandler(async (req, res) => {
  res.json({ success: true, data: await eventAnalytics(String(req.params.id), req.user!.id) });
}));

export default r;

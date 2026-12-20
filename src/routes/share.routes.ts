import { Router } from 'express';
import { Event } from '../models/Event';
import { asyncHandler } from '../utils/asyncHandler';
import { renderSharePage } from '../services/share.service';

const r = Router();

// OG tags so shared links get a proper preview
r.get('/events/:id', asyncHandler(async (req, res) => {
  const event = await Event.findById(req.params.id).lean();
  if (!event) return res.status(404).send('Event not found');
  res.type('html').send(renderSharePage(event));
}));

export default r;

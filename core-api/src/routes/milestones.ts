import { Router } from 'express';
import { z } from 'zod';
import { Milestone } from '../models/Milestone.js';
import { User } from '../models/User.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const submitWorkSchema = z.object({
  submission_note: z.string().min(10).max(5000),
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const milestones = await Milestone.find({
    $or: [{ client_id: req.userId }, { freelancer_id: req.userId }],
  }).sort({ order: 1, due_date: 1 });

  return res.json({ milestones: milestones.map((m) => m.toJSON()) });
});

router.post('/:id/submit-work', requireAuth, async (req: AuthRequest, res) => {
  const parsed = submitWorkSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const milestone = await Milestone.findById(req.params.id);
  if (!milestone) {
    return res.status(404).json({ error: 'Milestone not found' });
  }

  if (milestone.freelancer_id?.toString() !== req.userId) {
    return res.status(403).json({ error: 'Only the assigned freelancer can submit work' });
  }

  if (!['in_progress', 'pending', 'overdue'].includes(milestone.status)) {
    return res.status(400).json({ error: `Cannot submit work for milestone in "${milestone.status}" status` });
  }

  const user = await User.findById(req.userId);
  if (!user || user.account_status === 'banned') {
    return res.status(403).json({ error: 'Account restricted' });
  }

  milestone.status = 'under_review';
  milestone.submission_note = parsed.data.submission_note;
  milestone.submitted_at = new Date();
  milestone.submitted_by = user._id;
  await milestone.save();

  return res.json({ milestone: milestone.toJSON() });
});

export default router;
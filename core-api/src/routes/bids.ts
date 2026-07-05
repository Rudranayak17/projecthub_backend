import { Router } from 'express';
import { z } from 'zod';
import { Bid } from '../models/Bid.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { CreditBalance, CreditTransaction } from '../models/Credit.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const placeBidSchema = z.object({
  project_id: z.string(),
  amount: z.number().positive(),
  delivery_days: z.number().int().positive(),
  cover_letter: z.string().min(10),
});

router.get('/project/:projectId', requireAuth, async (req, res) => {
  const bids = await Bid.find({ project_id: req.params.projectId }).sort({ created_at: -1 });
  return res.json({ bids: bids.map((b) => b.toJSON()) });
});

router.get('/mine', requireAuth, async (req: AuthRequest, res) => {
  const bids = await Bid.find({ user_id: req.userId }).sort({ created_at: -1 });
  const projects = await Project.find({ _id: { $in: bids.map((b) => b.project_id) } });
  const projectMap = new Map(projects.map((p) => [p.id, p.toJSON()]));

  const enriched = bids.map((bid) => {
    const json = bid.toJSON() as Record<string, unknown>;
    const project = projectMap.get(bid.project_id);
    if (project) json.project = project;
    return json;
  });

  return res.json({ bids: enriched });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = placeBidSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const project = await Project.findById(parsed.data.project_id);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const credits = await CreditBalance.findOne({ user_id: req.userId });
  if (!credits || credits.balance < 1) {
    return res.status(402).json({ error: 'Insufficient credits' });
  }

  credits.balance -= 1;
  await credits.save();

  await CreditTransaction.create({
    user_id: req.userId,
    amount: -1,
    type: 'bid_placed',
    description: `Bid on: ${project.title}`,
    reference_id: project.id,
  });

  const bid = await Bid.create({
    ...parsed.data,
    user_id: user._id,
    bidder_name: user.full_name,
    bidder_avatar: user.avatar,
    credits_spent: 1,
  });

  project.bids_count += 1;
  await project.save();

  return res.status(201).json({ bid: bid.toJSON() });
});

export default router;
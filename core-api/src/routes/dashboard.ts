import { Router } from 'express';
import { Project } from '../models/Project.js';
import { Bid } from '../models/Bid.js';
import { Milestone } from '../models/Milestone.js';
import { Payment } from '../models/Payment.js';
import { Conversation } from '../models/Conversation.js';
import { CreditBalance } from '../models/Credit.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

router.get('/stats', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.userId!;

  const [myProjects, myBids, credits, conversations, milestones, payments] = await Promise.all([
    Project.countDocuments({ user_id: userId }),
    Bid.countDocuments({ user_id: userId }),
    CreditBalance.findOne({ user_id: userId }),
    Conversation.countDocuments({ participants: userId }),
    Milestone.find({
      $or: [{ client_id: userId }, { freelancer_id: userId }],
      status: 'completed',
    }),
    Payment.find({
      $or: [{ client_id: userId }, { freelancer_id: userId }],
      status: 'paid',
    }),
  ]);

  const totalEarnings = payments.reduce((sum, p) => sum + p.amount, 0);

  return res.json({
    stats: {
      active_projects: myProjects,
      total_earnings: totalEarnings,
      bids_placed: myBids,
      credits_balance: credits?.balance ?? 0,
      conversations: conversations,
      completed_milestones: milestones.length,
    },
  });
});

export default router;
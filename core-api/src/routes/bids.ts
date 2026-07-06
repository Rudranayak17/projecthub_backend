import { Router } from 'express';
import { z } from 'zod';
import { Bid } from '../models/Bid.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { Conversation } from '../models/Conversation.js';
import { Milestone } from '../models/Milestone.js';
import { Payment } from '../models/Payment.js';
import { CreditBalance, CreditTransaction } from '../models/Credit.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { requireActiveAccount } from '../middleware/accountGuard.js';
import { publishChatEvent } from '../lib/redis.js';
import { formatConversation } from './conversations.js';
import { calculatePlatformFee, recordPlatformRevenue } from '../lib/platformFee.js';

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

router.post('/', requireAuth, requireActiveAccount, async (req: AuthRequest, res) => {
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

  const fees = calculatePlatformFee(parsed.data.amount);

  const bid = await Bid.create({
    ...parsed.data,
    user_id: user._id,
    bidder_name: user.full_name,
    bidder_avatar: user.avatar,
    credits_spent: 1,
    platform_fee_percent: fees.platform_fee_percent,
    platform_fee: fees.platform_fee,
    net_amount: fees.net_amount,
  });

  await recordPlatformRevenue({
    source_type: 'bid',
    source_id: bid.id,
    gross_amount: parsed.data.amount,
    project_id: project.id,
    project_name: project.title,
    user_id: user._id.toString(),
    user_name: user.full_name,
    description: `5% platform fee on bid for "${project.title}"`,
    status: 'collected',
  });

  project.bids_count += 1;
  await project.save();

  return res.status(201).json({ bid: bid.toJSON() });
});

router.post('/:id/accept', requireAuth, requireActiveAccount, async (req: AuthRequest, res) => {
  const bid = await Bid.findById(req.params.id);
  if (!bid) {
    return res.status(404).json({ error: 'Bid not found' });
  }

  const project = await Project.findById(bid.project_id);
  if (!project || project.user_id?.toString() !== req.userId) {
    return res.status(403).json({ error: 'Only the project owner can accept bids' });
  }

  if (bid.status === 'accepted') {
    const existing = await Conversation.findOne({
      project_id: project.id,
      participants: { $all: [req.userId, bid.user_id] },
    });
    return res.json({
      bid: bid.toJSON(),
      conversation_id: existing?.id,
    });
  }

  bid.status = 'accepted';
  await bid.save();

  if (project.status === 'open') {
    project.status = 'in_progress';
    await project.save();
  }

  const freelancer = await User.findById(bid.user_id);
  const client = await User.findById(req.userId);

  let conversation = await Conversation.findOne({
    project_id: project.id,
    participants: { $all: [req.userId, bid.user_id] },
  });

  if (!conversation && freelancer && client) {
    conversation = await Conversation.create({
      project_id: project.id,
      project_name: project.title,
      participants: [client._id, freelancer._id],
      other_user: freelancer.full_name,
      other_user_avatar: freelancer.avatar,
      last_message: 'Bid accepted — let\'s get started!',
      last_message_time: new Date(),
      unread_counts: new Map(),
    });

    for (const pid of [client._id.toString(), freelancer._id.toString()]) {
      const formatted = await formatConversation(conversation, pid);
      await publishChatEvent(`user:${pid}`, {
        type: 'conversation_created',
        conversation: formatted,
      });
    }
  }

  const existingMilestones = await Milestone.countDocuments({ project_id: project.id });
  if (existingMilestones === 0 && client) {
    const milestoneData = [
      {
        title: 'Project Kickoff',
        description: 'Initial planning, requirements review, and setup.',
        amount: Math.round(bid.amount * 0.3),
        due_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        status: 'in_progress' as const,
        order: 1,
      },
      {
        title: 'Core Delivery',
        description: 'Main development and implementation work.',
        amount: Math.round(bid.amount * 0.5),
        due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        status: 'pending' as const,
        order: 2,
      },
      {
        title: 'Final Review & Launch',
        description: 'QA, revisions, and project handoff.',
        amount: Math.round(bid.amount * 0.2),
        due_date: new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10),
        status: 'pending' as const,
        order: 3,
      },
    ];

    for (const m of milestoneData) {
      const milestone = await Milestone.create({
        project_id: project.id,
        project_name: project.title,
        client_id: client._id,
        freelancer_id: freelancer?._id,
        client_name: client.full_name,
        client_avatar: client.avatar,
        ...m,
      });

      const paymentFees = calculatePlatformFee(m.amount);
      const payment = await Payment.create({
        project_id: project.id,
        project_name: project.title,
        milestone_id: milestone.id,
        milestone_title: milestone.title,
        client_id: client._id,
        freelancer_id: freelancer?._id,
        client_name: client.full_name,
        client_avatar: client.avatar,
        amount: m.amount,
        platform_fee_percent: paymentFees.platform_fee_percent,
        platform_fee: paymentFees.platform_fee,
        freelancer_payout: paymentFees.net_amount,
        status: m.order === 1 ? 'processing' : 'pending',
        method: 'upi',
        due_at: m.due_date,
        invoice_id: `INV-${Date.now()}-${m.order}`,
      });

      await recordPlatformRevenue({
        source_type: 'payment',
        source_id: payment.id,
        gross_amount: m.amount,
        project_id: project.id,
        project_name: project.title,
        user_id: client._id.toString(),
        user_name: client.full_name,
        description: `5% platform fee on milestone "${milestone.title}"`,
        status: m.order === 1 ? 'pending' : 'pending',
      });
    }
  }

  return res.json({
    bid: bid.toJSON(),
    conversation_id: conversation?.id,
  });
});

export default router;
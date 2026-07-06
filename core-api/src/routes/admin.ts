import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Bid } from '../models/Bid.js';
import { Payment } from '../models/Payment.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Milestone } from '../models/Milestone.js';
import { CallLog } from '../models/CallLog.js';
import { CreditBalance } from '../models/Credit.js';
import { PlatformRevenue } from '../models/PlatformRevenue.js';
import { Dispute } from '../models/Dispute.js';
import { requireAdmin, type AuthRequest } from '../middleware/auth.js';
import { PLATFORM_FEE_PERCENT } from '../lib/platformFee.js';
import { formatConversation } from './conversations.js';
import { formatMessageForAudit } from '../lib/messages.js';
import {
  freezeWalletFunds,
  unfreezeWalletFunds,
  deductFromFrozen,
  creditWallet,
} from '../lib/wallet.js';

const router = Router();

router.get('/stats', requireAdmin, async (_req, res) => {
  const [
    totalUsers,
    clients,
    freelancers,
    totalProjects,
    openProjects,
    totalBids,
    totalConversations,
    totalPayments,
    paidPayments,
    totalMilestones,
    totalCalls,
    creditBalances,
  ] = await Promise.all([
    User.countDocuments({ role: { $ne: 'admin' } }),
    User.countDocuments({ role: 'client' }),
    User.countDocuments({ role: 'freelancer' }),
    Project.countDocuments(),
    Project.countDocuments({ status: 'open' }),
    Bid.countDocuments(),
    Conversation.countDocuments(),
    Payment.countDocuments(),
    Payment.find({ status: 'paid' }),
    Milestone.countDocuments(),
    CallLog.countDocuments(),
    CreditBalance.find(),
  ]);

  const totalRevenue = paidPayments.reduce((sum, p) => sum + p.amount, 0);
  const totalCreditsInCirculation = creditBalances.reduce((sum, c) => sum + c.balance, 0);

  const [collectedFees, pendingFees, revenueByType] = await Promise.all([
    PlatformRevenue.aggregate<{ total: number }>([
      { $match: { status: 'collected' } },
      { $group: { _id: null, total: { $sum: '$platform_fee' } } },
    ]),
    PlatformRevenue.aggregate<{ total: number }>([
      { $match: { status: 'pending' } },
      { $group: { _id: null, total: { $sum: '$platform_fee' } } },
    ]),
    PlatformRevenue.aggregate<{ _id: string; total: number; count: number }>([
      { $group: { _id: '$source_type', total: { $sum: '$platform_fee' }, count: { $sum: 1 } } },
    ]),
  ]);

  const feeBreakdown = Object.fromEntries(
    revenueByType.map((row) => [row._id, { total_fee: row.total, count: row.count }]),
  );

  return res.json({
    stats: {
      total_users: totalUsers,
      clients,
      freelancers,
      total_projects: totalProjects,
      open_projects: openProjects,
      total_bids: totalBids,
      total_conversations: totalConversations,
      total_payments: totalPayments,
      total_revenue: totalRevenue,
      total_milestones: totalMilestones,
      total_calls: totalCalls,
      credits_in_circulation: totalCreditsInCirculation,
      platform_fee_percent: PLATFORM_FEE_PERCENT,
      platform_revenue_collected: collectedFees[0]?.total ?? 0,
      platform_revenue_pending: pendingFees[0]?.total ?? 0,
      platform_revenue_total:
        (collectedFees[0]?.total ?? 0) + (pendingFees[0]?.total ?? 0),
      platform_revenue_by_type: feeBreakdown,
    },
  });
});

router.get('/users', requireAdmin, async (req, res) => {
  const q = (req.query.q as string | undefined)?.trim();
  const role = req.query.role as string | undefined;
  const filter: Record<string, unknown> = { role: { $ne: 'admin' } };

  if (role && ['client', 'freelancer'].includes(role)) {
    filter.role = role;
  }

  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ full_name: regex }, { email: regex }, { username: regex }];
  }

  const users = await User.find(filter).sort({ created_at: -1 }).limit(100);
  const balances = await CreditBalance.find({ user_id: { $in: users.map((u) => u._id) } });
  const balanceMap = new Map(balances.map((b) => [b.user_id.toString(), b.balance]));

  return res.json({
    users: users.map((u) => {
      const json = u.toJSON();
      return {
        id: json.id,
        email: json.email,
        full_name: json.full_name,
        username: json.username,
        avatar: json.avatar,
        role: json.role,
        rating: json.rating,
        completed_projects: json.completed_projects,
        credits_balance: balanceMap.get(String(json.id)) ?? 0,
        account_status: json.account_status ?? 'active',
        scam_reports_count: json.scam_reports_count ?? 0,
        withdrawal_limit_inr: json.withdrawal_limit_inr ?? 1500,
        created_at: json.created_at instanceof Date ? json.created_at.toISOString() : String(json.created_at ?? ''),
      };
    }),
  });
});

router.get('/projects', requireAdmin, async (req, res) => {
  const status = req.query.status as string | undefined;
  const filter: Record<string, unknown> = {};
  if (status && ['open', 'in_progress', 'completed'].includes(status)) {
    filter.status = status;
  }

  const projects = await Project.find(filter).sort({ created_at: -1 }).limit(100);
  return res.json({ projects: projects.map((p) => p.toJSON()) });
});

router.get('/payments', requireAdmin, async (_req, res) => {
  const payments = await Payment.find().sort({ created_at: -1 }).limit(100);
  return res.json({ payments: payments.map((p) => p.toJSON()) });
});

router.get('/users/:userId/chats', requireAdmin, async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role === 'admin') {
    return res.status(404).json({ error: 'User not found' });
  }

  const userId = user._id.toString();
  const conversations = await Conversation.find({ participants: user._id }).sort({ last_message_time: -1 });
  const convIds = conversations.map((c) => c.id);

  const countRows = convIds.length
    ? await Message.aggregate<{ _id: string; total: number; deleted: number }>([
        { $match: { conversation_id: { $in: convIds } } },
        {
          $group: {
            _id: '$conversation_id',
            total: { $sum: 1 },
            deleted: { $sum: { $cond: [{ $eq: ['$is_deleted', true] }, 1, 0] } },
          },
        },
      ])
    : [];

  const countMap = new Map(countRows.map((row) => [row._id, row]));

  const formatted = await Promise.all(
    conversations.map(async (conv) => {
      const base = await formatConversation(conv, userId);
      const counts = countMap.get(conv.id);
      return {
        ...base,
        message_count: counts?.total ?? 0,
        deleted_message_count: counts?.deleted ?? 0,
      };
    }),
  );

  const userJson = user.toJSON();
  return res.json({
    user: {
      id: userJson.id,
      full_name: userJson.full_name,
      email: userJson.email,
      avatar: userJson.avatar,
      role: userJson.role,
    },
    conversations: formatted,
  });
});

router.get('/conversations/:conversationId/audit', requireAdmin, async (req, res) => {
  const conversation = await Conversation.findById(req.params.conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const messages = await Message.find({ conversation_id: req.params.conversationId }).sort({ created_at: 1 });
  const senderIds = [...new Set(messages.map((m) => m.sender_id))];
  const deletedByIds = [...new Set(messages.filter((m) => m.deleted_by).map((m) => m.deleted_by!))];
  const relatedIds = [...new Set([...senderIds, ...deletedByIds])];

  const relatedUsers = await User.find({ _id: { $in: relatedIds } });
  const nameMap = new Map(relatedUsers.map((u) => [u._id.toString(), u.full_name]));

  const participantDocs = await User.find({ _id: { $in: conversation.participants } });
  const participants = participantDocs.map((u) => {
    const json = u.toJSON();
    return {
      id: json.id,
      full_name: json.full_name,
      username: json.username,
      avatar: json.avatar,
      role: json.role,
    };
  });

  const convJson = conversation.toJSON();
  return res.json({
    conversation: {
      id: convJson.id,
      type: conversation.type || 'direct',
      name: conversation.name,
      project_name: conversation.project_name,
      participants,
      message_count: messages.length,
      deleted_message_count: messages.filter((m) => m.is_deleted).length,
    },
    messages: messages.map((m) =>
      formatMessageForAudit(m, {
        sender_name: nameMap.get(m.sender_id),
        deleted_by_name: m.deleted_by ? nameMap.get(m.deleted_by) : undefined,
      }),
    ),
  });
});

router.get('/revenue/logs', requireAdmin, async (req, res) => {
  const status = req.query.status as string | undefined;
  const source = req.query.source as string | undefined;
  const filter: Record<string, unknown> = {};

  if (status && ['collected', 'pending'].includes(status)) {
    filter.status = status;
  }
  if (source && ['bid', 'payment', 'credit_purchase'].includes(source)) {
    filter.source_type = source;
  }

  const logs = await PlatformRevenue.find(filter).sort({ created_at: -1 }).limit(200);

  const totals = await PlatformRevenue.aggregate<{ _id: string; total: number }>([
    { $group: { _id: '$status', total: { $sum: '$platform_fee' } } },
  ]);
  const totalMap = Object.fromEntries(totals.map((t) => [t._id, t.total]));

  return res.json({
    logs: logs.map((log) => {
      const json = log.toJSON();
      return {
        ...json,
        created_at:
          json.created_at instanceof Date ? json.created_at.toISOString() : String(json.created_at ?? ''),
      };
    }),
    summary: {
      collected: totalMap.collected ?? 0,
      pending: totalMap.pending ?? 0,
      total: (totalMap.collected ?? 0) + (totalMap.pending ?? 0),
      platform_fee_percent: PLATFORM_FEE_PERCENT,
    },
  });
});

const disputeMessageSchema = z.object({
  text: z.string().min(1).max(5000),
  is_internal: z.boolean().optional(),
});

const freezeSchema = z.object({
  freeze_freelancer: z.boolean().default(true),
  freeze_client: z.boolean().default(false),
  amount: z.number().positive().optional(),
  reason: z.string().min(5),
});

const resolveSchema = z.object({
  action: z.enum(['refund_full', 'refund_partial', 'release', 'dismiss']),
  refund_amount: z.number().nonnegative().optional(),
  resolution_summary: z.string().min(10),
  scam_confirmed: z.boolean().optional(),
  ban_user_id: z.string().optional(),
});

const accountActionSchema = z.object({
  reason: z.string().min(5),
});

router.get('/disputes', requireAdmin, async (req, res) => {
  const status = req.query.status as string | undefined;
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;

  const disputes = await Dispute.find(filter).sort({ created_at: -1 }).limit(200);
  return res.json({ disputes: disputes.map((d) => d.toJSON()) });
});

router.get('/disputes/:id', requireAdmin, async (req, res) => {
  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });
  return res.json({ dispute: dispute.toJSON() });
});

router.post('/disputes/:id/messages', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = disputeMessageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const admin = await User.findById(req.userId);
  if (!admin) return res.status(401).json({ error: 'Admin not found' });

  dispute.messages.push({
    sender_id: admin._id,
    sender_name: admin.full_name,
    sender_role: 'admin',
    text: parsed.data.text,
    is_internal: parsed.data.is_internal ?? false,
  });

  if (dispute.status === 'open') dispute.status = 'under_review';
  await dispute.save();
  return res.json({ dispute: dispute.toJSON() });
});

router.post('/disputes/:id/freeze', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = freezeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const admin = await User.findById(req.userId);
  let frozenAmount = 0;

  try {
    if (dispute.payment_id) {
      const payment = await Payment.findById(dispute.payment_id);
      if (payment && payment.freelancer_id) {
        const amount = parsed.data.amount ?? payment.freelancer_payout ?? payment.amount;
        await freezeWalletFunds(payment.freelancer_id, amount);
        frozenAmount = amount;
        payment.status = 'frozen';
        await payment.save();
      }
    } else if (parsed.data.amount && dispute.freelancer_id) {
      await freezeWalletFunds(dispute.freelancer_id, parsed.data.amount);
      frozenAmount = parsed.data.amount;
    }

    if (parsed.data.freeze_freelancer && dispute.freelancer_id) {
      await User.findByIdAndUpdate(dispute.freelancer_id, {
        account_status: 'frozen',
        freeze_reason: parsed.data.reason,
      });
    }
    if (parsed.data.freeze_client && dispute.client_id) {
      await User.findByIdAndUpdate(dispute.client_id, {
        account_status: 'frozen',
        freeze_reason: parsed.data.reason,
      });
    }

    dispute.status = 'funds_frozen';
    dispute.frozen_amount = frozenAmount;
    dispute.admin_id = admin?._id;
    dispute.admin_notes = parsed.data.reason;
    dispute.messages.push({
      sender_id: admin!._id,
      sender_name: admin!.full_name,
      sender_role: 'admin',
      text: `Funds frozen (₹${frozenAmount}). ${parsed.data.reason}`,
      is_internal: false,
    });
    await dispute.save();

    return res.json({ dispute: dispute.toJSON(), frozen_amount: frozenAmount });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Freeze failed' });
  }
});

router.post('/disputes/:id/unfreeze', requireAdmin, async (req: AuthRequest, res) => {
  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const admin = await User.findById(req.userId);

  try {
    if (dispute.frozen_amount > 0 && dispute.freelancer_id) {
      await unfreezeWalletFunds(dispute.freelancer_id, dispute.frozen_amount);
    }

    if (dispute.freelancer_id) {
      const freelancer = await User.findById(dispute.freelancer_id);
      if (freelancer?.account_status === 'frozen') {
        freelancer.account_status = 'active';
        freelancer.freeze_reason = '';
        await freelancer.save();
      }
    }
    if (dispute.client_id) {
      const client = await User.findById(dispute.client_id);
      if (client?.account_status === 'frozen') {
        client.account_status = 'active';
        client.freeze_reason = '';
        await client.save();
      }
    }

    if (dispute.payment_id) {
      const payment = await Payment.findById(dispute.payment_id);
      if (payment && payment.status === 'frozen') {
        payment.status = 'disputed';
        await payment.save();
      }
    }

    dispute.status = 'under_review';
    dispute.messages.push({
      sender_id: admin!._id,
      sender_name: admin!.full_name,
      sender_role: 'admin',
      text: 'Funds and accounts unfrozen. Case back under review.',
      is_internal: false,
    });
    await dispute.save();

    return res.json({ dispute: dispute.toJSON() });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Unfreeze failed' });
  }
});

router.post('/disputes/:id/resolve', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = resolveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const admin = await User.findById(req.userId);
  const { action, refund_amount, resolution_summary, scam_confirmed, ban_user_id } = parsed.data;

  try {
    if (action === 'refund_full' || action === 'refund_partial') {
      const refund = action === 'refund_full'
        ? (dispute.frozen_amount || refund_amount || 0)
        : (refund_amount ?? 0);

      if (refund > 0 && dispute.freelancer_id) {
        if (dispute.frozen_amount > 0) {
          await deductFromFrozen(dispute.freelancer_id, Math.min(refund, dispute.frozen_amount));
          const remainder = refund - Math.min(refund, dispute.frozen_amount);
          if (remainder > 0) {
            await deductFromFrozen(dispute.freelancer_id, remainder).catch(async () => {
              const { deductFromBalance } = await import('../lib/wallet.js');
              await deductFromBalance(dispute.freelancer_id!, remainder);
            });
          }
        }
        if (dispute.client_id) {
          await creditWallet(dispute.client_id, refund, { lifetime: false });
        }
        dispute.refund_amount = refund;
      }

      if (dispute.payment_id) {
        const payment = await Payment.findById(dispute.payment_id);
        if (payment) {
          payment.status = 'refunded';
          await payment.save();
        }
      }

      dispute.status = action === 'refund_full' ? 'resolved_refund' : 'resolved_partial';
    } else if (action === 'release') {
      if (dispute.frozen_amount > 0 && dispute.freelancer_id) {
        await unfreezeWalletFunds(dispute.freelancer_id, dispute.frozen_amount);
      }
      if (dispute.payment_id) {
        const payment = await Payment.findById(dispute.payment_id);
        if (payment && ['frozen', 'disputed'].includes(payment.status)) {
          payment.status = 'paid';
          await payment.save();
        }
      }
      dispute.status = 'resolved_release';
    } else {
      if (dispute.frozen_amount > 0 && dispute.freelancer_id) {
        await unfreezeWalletFunds(dispute.freelancer_id, dispute.frozen_amount);
      }
      dispute.status = 'dismissed';
    }

    if (scam_confirmed) {
      dispute.scam_confirmed = true;
      if (dispute.against_user) {
        await User.findByIdAndUpdate(dispute.against_user, { $inc: { scam_reports_count: 1 } });
      }
    }

    if (ban_user_id) {
      await User.findByIdAndUpdate(ban_user_id, {
        account_status: 'banned',
        ban_reason: resolution_summary,
      });
    }

    if (dispute.freelancer_id) {
      const freelancer = await User.findById(dispute.freelancer_id);
      if (freelancer?.account_status === 'frozen') {
        freelancer.account_status = 'active';
        freelancer.freeze_reason = '';
        await freelancer.save();
      }
    }
    if (dispute.client_id) {
      const client = await User.findById(dispute.client_id);
      if (client?.account_status === 'frozen') {
        client.account_status = 'active';
        client.freeze_reason = '';
        await client.save();
      }
    }

    dispute.resolution_summary = resolution_summary;
    dispute.admin_id = admin?._id;
    dispute.messages.push({
      sender_id: admin!._id,
      sender_name: admin!.full_name,
      sender_role: 'admin',
      text: `Case resolved: ${resolution_summary}`,
      is_internal: false,
    });
    await dispute.save();

    return res.json({ dispute: dispute.toJSON() });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Resolution failed' });
  }
});

router.post('/users/:userId/freeze', requireAdmin, async (req, res) => {
  const parsed = accountActionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const user = await User.findById(req.params.userId);
  if (!user || user.role === 'admin') return res.status(404).json({ error: 'User not found' });

  user.account_status = 'frozen';
  user.freeze_reason = parsed.data.reason;
  await user.save();
  return res.json({ user: user.toJSON() });
});

router.post('/users/:userId/unfreeze', requireAdmin, async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role === 'admin') return res.status(404).json({ error: 'User not found' });

  user.account_status = 'active';
  user.freeze_reason = '';
  await user.save();
  return res.json({ user: user.toJSON() });
});

router.post('/users/:userId/ban', requireAdmin, async (req, res) => {
  const parsed = accountActionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const user = await User.findById(req.params.userId);
  if (!user || user.role === 'admin') return res.status(404).json({ error: 'User not found' });

  user.account_status = 'banned';
  user.ban_reason = parsed.data.reason;
  await user.save();
  return res.json({ user: user.toJSON() });
});

router.post('/users/:userId/unban', requireAdmin, async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role === 'admin') return res.status(404).json({ error: 'User not found' });

  user.account_status = 'active';
  user.ban_reason = '';
  await user.save();
  return res.json({ user: user.toJSON() });
});

export default router;
import { Router } from 'express';
import { z } from 'zod';
import { Dispute } from '../models/Dispute.js';
import { User } from '../models/User.js';
import { Payment } from '../models/Payment.js';
import { Milestone } from '../models/Milestone.js';
import { Project } from '../models/Project.js';
import { Conversation } from '../models/Conversation.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateCaseNumber, canAccessDispute } from '../lib/disputeHelpers.js';

const router = Router();

const createDisputeSchema = z.object({
  type: z.enum(['work_dispute', 'payment_refund', 'scam_report', 'quality_issue', 'other']),
  category: z.string().min(2),
  title: z.string().min(5),
  description: z.string().min(20),
  project_id: z.string().optional(),
  payment_id: z.string().optional(),
  milestone_id: z.string().optional(),
  against_user_id: z.string().optional(),
  conversation_id: z.string().optional(),
});

const messageSchema = z.object({
  text: z.string().min(1).max(5000),
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.userId!;
  const user = await User.findById(userId);
  if (!user) return res.status(401).json({ error: 'User not found' });

  const filter =
    user.role === 'admin'
      ? {}
      : {
          $or: [
            { reported_by: userId },
            { client_id: userId },
            { freelancer_id: userId },
            { against_user: userId },
          ],
        };

  const disputes = await Dispute.find(filter).sort({ created_at: -1 }).limit(100);
  return res.json({ disputes: disputes.map((d) => d.toJSON()) });
});

router.get('/:id', requireAuth, async (req: AuthRequest, res) => {
  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const user = await User.findById(req.userId);
  if (!canAccessDispute(dispute, req.userId!, user?.role === 'admin')) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const json = dispute.toJSON() as Record<string, unknown>;
  if (user?.role !== 'admin') {
    const messages = (json.messages as Array<{ is_internal?: boolean }>) || [];
    json.messages = messages.filter((m) => !m.is_internal);
  }

  return res.json({ dispute: json });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createDisputeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const reporter = await User.findById(req.userId);
  if (!reporter) return res.status(401).json({ error: 'User not found' });
  if (reporter.account_status === 'banned') {
    return res.status(403).json({ error: 'Banned accounts cannot open support cases' });
  }

  const data = parsed.data;
  let clientId: string | undefined;
  let freelancerId: string | undefined;
  let projectName: string | undefined;
  let againstUserName: string | undefined;
  let conversationId = data.conversation_id;

  if (data.payment_id) {
    const payment = await Payment.findById(data.payment_id);
    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    clientId = payment.client_id.toString();
    freelancerId = payment.freelancer_id?.toString();
    projectName = payment.project_name;
    if (!data.project_id) data.project_id = payment.project_id;
  }

  if (data.milestone_id) {
    const milestone = await Milestone.findById(data.milestone_id);
    if (!milestone) return res.status(404).json({ error: 'Milestone not found' });
    clientId = milestone.client_id.toString();
    freelancerId = milestone.freelancer_id?.toString();
    projectName = milestone.project_name;
    if (!data.project_id) data.project_id = milestone.project_id;
  }

  if (data.project_id && !projectName) {
    const project = await Project.findById(data.project_id);
    if (project) projectName = project.title;
  }

  if (data.against_user_id) {
    const against = await User.findById(data.against_user_id);
    if (!against) return res.status(404).json({ error: 'Reported user not found' });
    againstUserName = against.full_name;
    if (!clientId && !freelancerId) {
      if (against.role === 'freelancer' && reporter.role === 'client') {
        clientId = reporter._id.toString();
        freelancerId = against._id.toString();
      } else if (against.role === 'client' && reporter.role === 'freelancer') {
        freelancerId = reporter._id.toString();
        clientId = against._id.toString();
      }
    }
  }

  if (!conversationId && clientId && freelancerId) {
    const conv = await Conversation.findOne({
      participants: { $all: [clientId, freelancerId] },
      project_id: data.project_id,
    });
    if (conv) conversationId = conv.id;
  }

  const caseNumber = await generateCaseNumber();

  const dispute = await Dispute.create({
    case_number: caseNumber,
    type: data.type,
    category: data.category,
    title: data.title,
    description: data.description,
    status: 'open',
    project_id: data.project_id,
    project_name: projectName,
    payment_id: data.payment_id,
    milestone_id: data.milestone_id,
    conversation_id: conversationId,
    reported_by: reporter._id,
    reported_by_name: reporter.full_name,
    against_user: data.against_user_id,
    against_user_name: againstUserName,
    client_id: clientId,
    freelancer_id: freelancerId,
    messages: [
      {
        sender_id: reporter._id,
        sender_name: reporter.full_name,
        sender_role: reporter.role === 'admin' ? 'admin' : reporter.role,
        text: data.description,
        is_internal: false,
      },
    ],
  });

  if (data.type === 'scam_report' && data.against_user_id) {
    await User.findByIdAndUpdate(data.against_user_id, { $inc: { scam_reports_count: 1 } });
  }

  if (data.payment_id) {
    const payment = await Payment.findById(data.payment_id);
    if (payment && payment.status === 'paid') {
      payment.status = 'disputed';
      await payment.save();
    }
  }

  return res.status(201).json({ dispute: dispute.toJSON() });
});

router.post('/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const dispute = await Dispute.findById(req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Case not found' });

  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ error: 'User not found' });
  if (!canAccessDispute(dispute, req.userId!, user.role === 'admin')) {
    return res.status(403).json({ error: 'Access denied' });
  }

  if (user.account_status === 'banned') {
    return res.status(403).json({ error: 'Banned accounts cannot post messages' });
  }

  if (['resolved_refund', 'resolved_release', 'resolved_partial', 'dismissed', 'closed'].includes(dispute.status)) {
    return res.status(400).json({ error: 'This case is closed' });
  }

  const senderRole =
    user.role === 'admin' ? 'admin' : (user.role as 'client' | 'freelancer');

  dispute.messages.push({
    sender_id: user._id,
    sender_name: user.full_name,
    sender_role: senderRole,
    text: parsed.data.text,
    is_internal: false,
  });

  if (dispute.status === 'open') {
    dispute.status = 'under_review';
  }

  await dispute.save();
  return res.json({ dispute: dispute.toJSON() });
});

export default router;
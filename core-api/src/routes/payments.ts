import { Router } from 'express';
import { Payment } from '../models/Payment.js';
import { PlatformRevenue } from '../models/PlatformRevenue.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { requireActiveAccount } from '../middleware/accountGuard.js';
import { calculatePlatformFee, recordPlatformRevenue } from '../lib/platformFee.js';
import { creditWallet } from '../lib/wallet.js';

const router = Router();

router.get('/fee-info', (_req, res) => {
  return res.json({ platform_fee_percent: 5 });
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const payments = await Payment.find({
    $or: [{ client_id: req.userId }, { freelancer_id: req.userId }],
  }).sort({ due_at: -1 });

  return res.json({ payments: payments.map((p) => p.toJSON()) });
});

router.post('/:id/pay', requireAuth, requireActiveAccount, async (req: AuthRequest, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) {
    return res.status(404).json({ error: 'Payment not found' });
  }

  if (payment.client_id.toString() !== req.userId) {
    return res.status(403).json({ error: 'Only the client can pay this invoice' });
  }

  if (payment.status === 'paid') {
    return res.json({ payment: payment.toJSON() });
  }

  const fees = calculatePlatformFee(payment.amount);
  payment.platform_fee_percent = fees.platform_fee_percent;
  payment.platform_fee = fees.platform_fee;
  payment.freelancer_payout = fees.net_amount;
  payment.status = 'paid';
  payment.paid_at = new Date().toISOString().slice(0, 10);
  await payment.save();

  const existingRevenue = await PlatformRevenue.findOne({
    source_type: 'payment',
    source_id: payment.id,
  });

  if (existingRevenue) {
    existingRevenue.status = 'collected';
    existingRevenue.gross_amount = payment.amount;
    existingRevenue.platform_fee = fees.platform_fee;
    existingRevenue.net_amount = fees.net_amount;
    await existingRevenue.save();
  } else {
    await recordPlatformRevenue({
      source_type: 'payment',
      source_id: payment.id,
      gross_amount: payment.amount,
      project_id: payment.project_id,
      project_name: payment.project_name,
      user_id: payment.client_id.toString(),
      user_name: payment.client_name,
      description: `5% platform fee on payment for "${payment.milestone_title || payment.project_name}"`,
      status: 'collected',
    });
  }

  if (payment.freelancer_id) {
    await creditWallet(payment.freelancer_id, fees.net_amount);
  }

  return res.json({ payment: payment.toJSON() });
});

export default router;
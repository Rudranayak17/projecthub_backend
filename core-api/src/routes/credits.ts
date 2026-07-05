import { Router } from 'express';
import { z } from 'zod';
import { CreditBalance, CreditTransaction, CreditPlan } from '../models/Credit.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const purchaseSchema = z.object({
  plan_id: z.string(),
});

router.get('/balance', requireAuth, async (req: AuthRequest, res) => {
  let balance = await CreditBalance.findOne({ user_id: req.userId });
  if (!balance) {
    balance = await CreditBalance.create({ user_id: req.userId, balance: 20, lifetime_earned: 20 });
  }
  return res.json({ balance: balance.balance });
});

router.get('/transactions', requireAuth, async (req: AuthRequest, res) => {
  const transactions = await CreditTransaction.find({ user_id: req.userId }).sort({ created_at: -1 });
  return res.json({
    transactions: transactions.map((t) => ({
      ...t.toJSON(),
      user_id: req.userId,
    })),
  });
});

router.get('/plans', async (_req, res) => {
  const plans = await CreditPlan.find().sort({ price_inr: 1 });
  return res.json({ plans: plans.map((p) => p.toObject()) });
});

router.post('/purchase', requireAuth, async (req: AuthRequest, res) => {
  const parsed = purchaseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const plan = await CreditPlan.findOne({ id: parsed.data.plan_id });
  if (!plan) {
    return res.status(404).json({ error: 'Plan not found' });
  }

  let balance = await CreditBalance.findOne({ user_id: req.userId });
  if (!balance) {
    balance = await CreditBalance.create({ user_id: req.userId });
  }

  balance.balance += plan.credits;
  balance.lifetime_earned += plan.credits;
  await balance.save();

  await CreditTransaction.create({
    user_id: req.userId,
    amount: plan.credits,
    type: plan.type === 'subscription' ? 'subscription' : 'purchase',
    description: `${plan.name} purchase (${plan.credits} credits)`,
    reference_id: plan.id,
  });

  return res.json({ balance: balance.balance });
});

export default router;
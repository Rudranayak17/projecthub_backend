import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { requireActiveAccount } from '../middleware/accountGuard.js';
import {
  getWalletSummary,
  requestWithdrawal,
  deductFromBalance,
} from '../lib/wallet.js';
import { Withdrawal } from '../models/Wallet.js';
import { CreditBalance, CreditTransaction } from '../models/Credit.js';

const router = Router();

const INR_TO_BITS_RATE = 10;

const withdrawSchema = z.object({
  amount: z.number().positive(),
  method: z.enum(['bank_transfer', 'upi']).default('upi'),
});

const convertSchema = z.object({
  amount_inr: z.number().positive(),
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const summary = await getWalletSummary(req.userId!);
    return res.json({ wallet: summary });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load wallet' });
  }
});

router.get('/withdrawals', requireAuth, async (req: AuthRequest, res) => {
  const withdrawals = await Withdrawal.find({ user_id: req.userId }).sort({ created_at: -1 }).limit(50);
  return res.json({ withdrawals: withdrawals.map((w) => w.toJSON()) });
});

router.post('/withdraw', requireAuth, requireActiveAccount, async (req: AuthRequest, res) => {
  const parsed = withdrawSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const { wallet, withdrawal } = await requestWithdrawal(
      req.userId!,
      parsed.data.amount,
      parsed.data.method,
    );
    const summary = await getWalletSummary(req.userId!);
    return res.json({
      withdrawal: withdrawal.toJSON(),
      wallet: summary,
      balance_inr: wallet.balance_inr,
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Withdrawal failed' });
  }
});

router.post('/convert-to-bits', requireAuth, requireActiveAccount, async (req: AuthRequest, res) => {
  const parsed = convertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const amountInr = parsed.data.amount_inr;
  const bitsToAdd = Math.floor(amountInr / INR_TO_BITS_RATE);
  if (bitsToAdd < 1) {
    return res.status(400).json({ error: `Minimum conversion is ₹${INR_TO_BITS_RATE} (1 bit)` });
  }

  const actualInr = bitsToAdd * INR_TO_BITS_RATE;

  try {
    await deductFromBalance(req.userId!, actualInr);

    let balance = await CreditBalance.findOne({ user_id: req.userId });
    if (!balance) {
      balance = await CreditBalance.create({ user_id: req.userId });
    }
    balance.balance += bitsToAdd;
    balance.lifetime_earned += bitsToAdd;
    await balance.save();

    await CreditTransaction.create({
      user_id: req.userId,
      amount: bitsToAdd,
      type: 'purchase',
      description: `Converted ₹${actualInr} wallet balance to ${bitsToAdd} bits`,
    });

    const summary = await getWalletSummary(req.userId!);
    return res.json({
      bits_added: bitsToAdd,
      inr_deducted: actualInr,
      bits_balance: balance.balance,
      wallet: summary,
      conversion_rate: `₹${INR_TO_BITS_RATE} = 1 bit`,
    });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Conversion failed' });
  }
});

export default router;
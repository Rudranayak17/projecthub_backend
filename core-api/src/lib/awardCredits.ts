import { CreditBalance, CreditTransaction } from '../models/Credit.js';
import type mongoose from 'mongoose';

type CreditType = 'purchase' | 'subscription' | 'bid_placed' | 'bid_refund' | 'bonus' | 'admin' | 'referral' | 'profile_bonus';

export async function awardCredits(
  userId: mongoose.Types.ObjectId | string,
  amount: number,
  type: CreditType,
  description: string,
  referenceId?: string,
) {
  let balance = await CreditBalance.findOne({ user_id: userId });
  if (!balance) {
    balance = await CreditBalance.create({ user_id: userId, balance: 0, lifetime_earned: 0 });
  }

  balance.balance += amount;
  balance.lifetime_earned += amount;
  await balance.save();

  await CreditTransaction.create({
    user_id: userId,
    amount,
    type,
    description,
    reference_id: referenceId,
  });

  return balance.balance;
}
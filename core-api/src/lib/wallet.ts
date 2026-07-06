import mongoose from 'mongoose';
import { WalletBalance, Withdrawal } from '../models/Wallet.js';
import { User, type UserDoc } from '../models/User.js';
import { calculateWithdrawalLimit } from './withdrawalLimits.js';

export async function getOrCreateWallet(userId: string | mongoose.Types.ObjectId) {
  let wallet = await WalletBalance.findOne({ user_id: userId });
  if (!wallet) {
    wallet = await WalletBalance.create({ user_id: userId });
  }
  return wallet;
}

export async function creditWallet(
  userId: string | mongoose.Types.ObjectId,
  amount: number,
  options?: { lifetime?: boolean },
) {
  const wallet = await getOrCreateWallet(userId);
  wallet.balance_inr += amount;
  if (options?.lifetime !== false) {
    wallet.lifetime_earned += amount;
  }
  await wallet.save();
  return wallet;
}

export async function freezeWalletFunds(userId: string | mongoose.Types.ObjectId, amount: number) {
  const wallet = await getOrCreateWallet(userId);
  const available = wallet.balance_inr - wallet.frozen_inr;
  if (amount > available) {
    throw new Error(`Insufficient available balance to freeze (available: ₹${available})`);
  }
  wallet.frozen_inr += amount;
  await wallet.save();
  return wallet;
}

export async function unfreezeWalletFunds(userId: string | mongoose.Types.ObjectId, amount: number) {
  const wallet = await getOrCreateWallet(userId);
  wallet.frozen_inr = Math.max(0, wallet.frozen_inr - amount);
  await wallet.save();
  return wallet;
}

export async function deductFromFrozen(userId: string | mongoose.Types.ObjectId, amount: number) {
  const wallet = await getOrCreateWallet(userId);
  if (amount > wallet.frozen_inr) {
    throw new Error('Frozen amount insufficient');
  }
  wallet.frozen_inr -= amount;
  wallet.balance_inr -= amount;
  await wallet.save();
  return wallet;
}

export async function deductFromBalance(userId: string | mongoose.Types.ObjectId, amount: number) {
  const wallet = await getOrCreateWallet(userId);
  const available = wallet.balance_inr - wallet.frozen_inr;
  if (amount > available) {
    throw new Error(`Insufficient available balance (available: ₹${available})`);
  }
  wallet.balance_inr -= amount;
  await wallet.save();
  return wallet;
}

export function getEffectiveWithdrawalLimit(user: UserDoc): number {
  const calculated = calculateWithdrawalLimit(user.completed_projects ?? 0);
  const custom = user.withdrawal_limit_inr ?? 0;
  return Math.max(calculated, custom);
}

export async function getWalletSummary(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw new Error('User not found');

  const wallet = await getOrCreateWallet(userId);
  const limit = getEffectiveWithdrawalLimit(user);
  const available = wallet.balance_inr - wallet.frozen_inr;

  return {
    balance_inr: wallet.balance_inr,
    frozen_inr: wallet.frozen_inr,
    available_inr: available,
    lifetime_earned: wallet.lifetime_earned,
    lifetime_withdrawn: wallet.lifetime_withdrawn,
    withdrawal_limit_inr: limit,
    account_status: user.account_status,
    freeze_reason: user.freeze_reason,
    ban_reason: user.ban_reason,
  };
}

export async function requestWithdrawal(
  userId: string,
  amount: number,
  method: 'bank_transfer' | 'upi' = 'upi',
) {
  const user = await User.findById(userId);
  if (!user) throw new Error('User not found');

  const wallet = await getOrCreateWallet(userId);
  const limit = getEffectiveWithdrawalLimit(user);
  const available = wallet.balance_inr - wallet.frozen_inr;

  if (amount <= 0) throw new Error('Amount must be positive');
  if (amount > limit) {
    throw new Error(`Withdrawal limit is ₹${limit}. Complete more projects to increase your limit.`);
  }
  if (amount > available) {
    throw new Error(`Insufficient available balance (₹${available})`);
  }

  wallet.balance_inr -= amount;
  wallet.lifetime_withdrawn += amount;
  await wallet.save();

  const withdrawal = await Withdrawal.create({
    user_id: userId,
    amount,
    method,
    status: 'pending',
    notes: 'Withdrawal request submitted',
  });

  return { wallet, withdrawal };
}
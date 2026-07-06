import type { Response, NextFunction } from 'express';
import { User } from '../models/User.js';
import type { AuthRequest } from './auth.js';

export async function requireActiveAccount(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(401).json({ error: 'User not found' });
  }

  if (user.account_status === 'banned') {
    return res.status(403).json({
      error: 'Account banned',
      code: 'account_banned',
      reason: user.ban_reason || 'Contact support',
    });
  }

  if (user.account_status === 'frozen') {
    return res.status(403).json({
      error: 'Account frozen — transactions disabled during dispute review',
      code: 'account_frozen',
      reason: user.freeze_reason || 'An admin is reviewing a support case',
    });
  }

  next();
}
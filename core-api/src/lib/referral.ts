import { User } from '../models/User.js';

export async function generateReferralCode(username: string): Promise<string> {
  const base = username.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'FLEX';
  for (let attempt = 0; attempt < 10; attempt++) {
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = `${base}${suffix}`;
    const exists = await User.findOne({ referral_code: code });
    if (!exists) return code;
  }
  return `REF${Date.now().toString(36).toUpperCase().slice(-8)}`;
}
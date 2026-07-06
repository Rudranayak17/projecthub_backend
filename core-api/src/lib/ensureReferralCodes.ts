import { User } from '../models/User.js';
import { generateReferralCode } from './referral.js';

export async function ensureReferralCodes() {
  const users = await User.find({
    $or: [{ referral_code: { $exists: false } }, { referral_code: null }, { referral_code: '' }],
  });

  let updated = 0;
  for (const user of users) {
    user.referral_code = await generateReferralCode(user.username);
    await user.save();
    updated += 1;
  }

  return updated;
}
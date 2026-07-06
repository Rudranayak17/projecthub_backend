import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { CreditBalance, CreditTransaction } from '../models/Credit.js';
import { requireAuth, signToken, type AuthRequest } from '../middleware/auth.js';
import { generateUsername } from '../lib/username.js';
import { generateReferralCode } from '../lib/referral.js';
import { awardCredits } from '../lib/awardCredits.js';
import { SIGNUP_BONUS_BITS, REFERRAL_BONUS_BITS } from '../lib/bonuses.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().min(2),
  role: z.enum(['client', 'freelancer']),
  referral_code: z.string().trim().toUpperCase().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function avatarUrl(name: string) {
  const initials = name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&background=1385f5&color=fff&bold=true`;
}

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { email, password, full_name, role, referral_code } = parsed.data;
  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  let referrer = null;
  if (referral_code) {
    referrer = await User.findOne({ referral_code: referral_code.toUpperCase() });
    if (!referrer) {
      return res.status(400).json({ error: 'Invalid referral code. Check the link and try again.' });
    }
  }

  const hashed = await bcrypt.hash(password, 10);
  const username = await generateUsername(full_name);
  const userReferralCode = await generateReferralCode(username);

  const user = await User.create({
    email,
    password: hashed,
    full_name,
    username,
    role,
    avatar: avatarUrl(full_name),
    referral_code: userReferralCode,
    referred_by: referrer?._id,
  });

  await CreditBalance.create({
    user_id: user._id,
    balance: SIGNUP_BONUS_BITS,
    lifetime_earned: SIGNUP_BONUS_BITS,
  });
  await CreditTransaction.create({
    user_id: user._id,
    amount: SIGNUP_BONUS_BITS,
    type: 'bonus',
    description: `Signup bonus — ${SIGNUP_BONUS_BITS} bits`,
  });

  if (referrer) {
    await awardCredits(
      referrer._id,
      REFERRAL_BONUS_BITS,
      'referral',
      `Referral bonus — ${user.full_name} signed up (+${REFERRAL_BONUS_BITS} bits)`,
      user._id.toString(),
    );
  }

  const token = signToken(user._id.toString());
  return res.status(201).json({
    token,
    user: user.toJSON(),
    signup_bonus: SIGNUP_BONUS_BITS,
    referral_applied: !!referrer,
  });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { email, password } = parsed.data;
  const user = await User.findOne({ email });
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = signToken(user._id.toString());
  return res.json({ token, user: user.toJSON() });
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  return res.json({ user: user.toJSON() });
});

export default router;
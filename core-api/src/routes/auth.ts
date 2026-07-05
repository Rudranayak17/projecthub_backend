import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { CreditBalance, CreditTransaction } from '../models/Credit.js';
import { requireAuth, signToken, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().min(2),
  role: z.enum(['client', 'freelancer']),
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

  const { email, password, full_name, role } = parsed.data;
  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const hashed = await bcrypt.hash(password, 10);
  const user = await User.create({
    email,
    password: hashed,
    full_name,
    role,
    avatar: avatarUrl(full_name),
  });

  await CreditBalance.create({ user_id: user._id, balance: 20, lifetime_earned: 20 });
  await CreditTransaction.create({
    user_id: user._id,
    amount: 20,
    type: 'bonus',
    description: 'Welcome bonus credits',
  });

  const token = signToken(user._id.toString());
  return res.status(201).json({ token, user: user.toJSON() });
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
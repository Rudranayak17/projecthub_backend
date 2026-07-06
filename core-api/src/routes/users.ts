import { Router } from 'express';
import { User } from '../models/User.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { normalizeUsernameQuery } from '../lib/username.js';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const q = (req.query.q as string | undefined)?.trim();
  const filter: Record<string, unknown> = { _id: { $ne: req.userId } };

  if (q) {
    const normalized = normalizeUsernameQuery(q);
    const regex = new RegExp(normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ full_name: regex }, { email: regex }, { username: regex }];
  }

  const users = await User.find(filter).sort({ full_name: 1 }).limit(30);
  return res.json({
    users: users.map((u) => {
      const json = u.toJSON();
      return {
        id: json.id,
        full_name: json.full_name,
        username: json.username,
        email: json.email,
        avatar: json.avatar,
        role: json.role,
      };
    }),
  });
});

router.get('/by-username/:username', requireAuth, async (req: AuthRequest, res) => {
  const username = normalizeUsernameQuery(req.params.username);
  const user = await User.findOne({ username, _id: { $ne: req.userId } });
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  const json = user.toJSON();
  return res.json({
    user: {
      id: json.id,
      full_name: json.full_name,
      username: json.username,
      avatar: json.avatar,
      role: json.role,
    },
  });
});

export default router;
import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { awardCredits } from '../lib/awardCredits.js';
import {
  GITHUB_VERIFY_BONUS_BITS,
  LINKEDIN_VERIFY_BONUS_BITS,
} from '../lib/bonuses.js';
import {
  isValidGithubUrl,
  isValidLinkedinUrl,
  normalizeUrl,
  verifyUrlReachable,
  verifyLinkedinProfile,
} from '../lib/urlVerify.js';

const router = Router();

const updateProfileSchema = z.object({
  full_name: z.string().min(2).optional(),
  bio: z.string().max(500).optional(),
  github_url: z.string().max(300).optional(),
  linkedin_url: z.string().max(300).optional(),
});

function profilePayload(user: InstanceType<typeof User>) {
  const json = user.toJSON() as Record<string, unknown>;
  return {
    id: json.id,
    email: json.email,
    full_name: json.full_name,
    username: json.username,
    avatar: json.avatar,
    role: json.role,
    bio: json.bio || '',
    github_url: json.github_url || '',
    linkedin_url: json.linkedin_url || '',
    github_verified: json.github_verified || false,
    linkedin_verified: json.linkedin_verified || false,
    referral_code: json.referral_code || '',
    referral_count: json.referral_count ?? 0,
  };
}

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const referralCount = await User.countDocuments({ referred_by: user._id });

  const json = user.toJSON() as Record<string, unknown>;
  return res.json({
    profile: {
      ...profilePayload(user),
      referral_count: referralCount,
    },
    bonuses: {
      github_verify_bits: GITHUB_VERIFY_BONUS_BITS,
      linkedin_verify_bits: LINKEDIN_VERIFY_BONUS_BITS,
    },
  });
});

router.patch('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const { full_name, bio, github_url, linkedin_url } = parsed.data;

  if (full_name !== undefined) user.full_name = full_name;
  if (bio !== undefined) user.bio = bio;

  if (github_url !== undefined) {
    const normalized = github_url.trim() ? normalizeUrl(github_url) : '';
    if (normalized && !isValidGithubUrl(normalized)) {
      return res.status(400).json({ error: 'Invalid GitHub URL. Use format: https://github.com/username' });
    }
    if (normalized !== user.github_url) {
      user.github_url = normalized;
      user.github_verified = false;
    }
  }

  if (linkedin_url !== undefined) {
    const normalized = linkedin_url.trim() ? normalizeUrl(linkedin_url) : '';
    if (normalized && !isValidLinkedinUrl(normalized)) {
      return res.status(400).json({ error: 'Invalid LinkedIn URL. Use format: https://linkedin.com/in/username' });
    }
    if (normalized !== user.linkedin_url) {
      user.linkedin_url = normalized;
      user.linkedin_verified = false;
    }
  }

  await user.save();

  const referralCount = await User.countDocuments({ referred_by: user._id });
  return res.json({
    profile: { ...profilePayload(user), referral_count: referralCount },
  });
});

router.post('/verify-github', requireAuth, async (req: AuthRequest, res) => {
  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  if (!user.github_url) {
    return res.status(400).json({ error: 'Add your GitHub URL first' });
  }

  if (!isValidGithubUrl(user.github_url)) {
    return res.status(400).json({ error: 'Invalid GitHub URL format' });
  }

  if (user.github_verified) {
    return res.json({
      profile: profilePayload(user),
      message: 'GitHub already verified',
      bits_awarded: 0,
    });
  }

  const check = await verifyUrlReachable(user.github_url);
  if (!check.ok) {
    return res.status(400).json({ error: check.reason || 'GitHub URL could not be verified' });
  }

  user.github_verified = true;
  await user.save();

  const newBalance = await awardCredits(
    user._id,
    GITHUB_VERIFY_BONUS_BITS,
    'profile_bonus',
    `GitHub profile verified (+${GITHUB_VERIFY_BONUS_BITS} bits)`,
    'github',
  );

  return res.json({
    profile: profilePayload(user),
    message: `GitHub verified! +${GITHUB_VERIFY_BONUS_BITS} bits added.`,
    bits_awarded: GITHUB_VERIFY_BONUS_BITS,
    balance: newBalance,
  });
});

router.post('/verify-linkedin', requireAuth, async (req: AuthRequest, res) => {
  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  if (!user.linkedin_url) {
    return res.status(400).json({ error: 'Add your LinkedIn URL first' });
  }

  if (!isValidLinkedinUrl(user.linkedin_url)) {
    return res.status(400).json({ error: 'Invalid LinkedIn URL format' });
  }

  if (user.linkedin_verified) {
    return res.json({
      profile: profilePayload(user),
      message: 'LinkedIn already verified',
      bits_awarded: 0,
    });
  }

  const check = await verifyLinkedinProfile(user.linkedin_url);
  if (!check.ok) {
    return res.status(400).json({ error: check.reason || 'LinkedIn URL could not be verified' });
  }

  user.linkedin_verified = true;
  await user.save();

  const newBalance = await awardCredits(
    user._id,
    LINKEDIN_VERIFY_BONUS_BITS,
    'profile_bonus',
    `LinkedIn profile verified (+${LINKEDIN_VERIFY_BONUS_BITS} bits)`,
    'linkedin',
  );

  return res.json({
    profile: profilePayload(user),
    message: `LinkedIn verified! +${LINKEDIN_VERIFY_BONUS_BITS} bits added.`,
    bits_awarded: LINKEDIN_VERIFY_BONUS_BITS,
    balance: newBalance,
  });
});

export default router;
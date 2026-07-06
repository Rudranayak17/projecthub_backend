import { Router } from 'express';
import { z } from 'zod';
import { CallLog } from '../models/CallLog.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const createCallSchema = z.object({
  direction: z.enum(['incoming', 'outgoing']),
  status: z.enum(['completed', 'missed', 'failed', 'declined']),
  type: z.enum(['video', 'audio']),
  peer_name: z.string(),
  peer_avatar: z.string().optional(),
  project_id: z.string().optional(),
  project_name: z.string(),
  duration_seconds: z.number().default(0),
  network_quality: z.enum(['good', 'medium', 'poor']).default('good'),
  notes: z.string().optional(),
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const logs = await CallLog.find({ user_id: req.userId }).sort({ started_at: -1 });
  return res.json({
    calls: logs.map((c) => ({
      ...c.toJSON(),
      started_at: c.started_at.toISOString(),
    })),
  });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createCallSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const log = await CallLog.create({
    ...parsed.data,
    user_id: req.userId,
    started_at: new Date(),
  });

  return res.status(201).json({
    call: { ...log.toJSON(), started_at: log.started_at.toISOString() },
  });
});

export default router;
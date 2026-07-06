import { Router } from 'express';
import { z } from 'zod';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

const createProjectSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(10),
  budget: z.number().positive(),
  deadline: z.string(),
  category: z.string(),
  skills: z.array(z.string()).default([]),
  image: z.string().optional(),
});

router.get('/', optionalAuth, async (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  let query = Project.find().sort({ created_at: -1 });
  if (limit) query = query.limit(limit);
  const projects = await query.exec();
  return res.json({ projects: projects.map((p) => p.toJSON()) });
});

router.get('/mine', requireAuth, async (req: AuthRequest, res) => {
  const projects = await Project.find({ user_id: req.userId }).sort({ created_at: -1 });
  return res.json({ projects: projects.map((p) => p.toJSON()) });
});

router.get('/:id', async (req, res) => {
  const project = await Project.findById(req.params.id);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }
  return res.json({ project: project.toJSON() });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const project = await Project.create({
    ...parsed.data,
    author_name: user.full_name,
    author_avatar: user.avatar,
    user_id: user._id,
    image:
      parsed.data.image ||
      'https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg?auto=compress&cs=tinysrgb&w=800&h=500&fit=crop',
  });

  return res.status(201).json({ project: project.toJSON() });
});

export default router;
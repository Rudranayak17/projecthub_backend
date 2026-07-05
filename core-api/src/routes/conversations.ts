import { Router } from 'express';
import { z } from 'zod';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { publishChatEvent } from '../lib/redis.js';

const router = Router();

const createConversationSchema = z.object({
  project_id: z.string(),
  project_name: z.string(),
  other_user_id: z.string(),
});

async function formatConversation(conv: InstanceType<typeof Conversation>, userId: string) {
  const json = conv.toJSON() as Record<string, unknown>;
  const unreadMap = conv.unread_counts as Map<string, number> | Record<string, number>;
  const unread =
    unreadMap instanceof Map
      ? unreadMap.get(userId) || 0
      : (unreadMap as Record<string, number>)?.[userId] || 0;

  const otherId = conv.participants.find((p) => p.toString() !== userId)?.toString();
  let otherUser = conv.other_user;
  let otherAvatar = conv.other_user_avatar;
  if (otherId) {
    const user = await User.findById(otherId);
    if (user) {
      otherUser = user.full_name;
      otherAvatar = user.avatar;
    }
  }

  return {
    id: json.id,
    project_name: json.project_name,
    other_user: otherUser,
    other_user_avatar: otherAvatar,
    last_message: json.last_message,
    last_message_time: json.last_message_time,
    unread_count: unread,
    online: false,
  };
}

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const conversations = await Conversation.find({ participants: req.userId }).sort({
    last_message_time: -1,
  });
  const formatted = await Promise.all(conversations.map((c) => formatConversation(c, req.userId!)));
  return res.json({ conversations: formatted });
});

router.get('/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const messages = await Message.find({ conversation_id: req.params.id }).sort({ created_at: 1 });
  return res.json({ messages: messages.map((m) => m.toJSON()) });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createConversationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const otherUser = await User.findById(parsed.data.other_user_id);
  if (!otherUser) {
    return res.status(404).json({ error: 'Other user not found' });
  }

  const existing = await Conversation.findOne({
    project_id: parsed.data.project_id,
    participants: { $all: [req.userId, otherUser._id] },
  });

  if (existing) {
    return res.json({ conversation: await formatConversation(existing, req.userId!) });
  }

  const conversation = await Conversation.create({
    project_id: parsed.data.project_id,
    project_name: parsed.data.project_name,
    participants: [req.userId, otherUser._id],
    other_user: otherUser.full_name,
    other_user_avatar: otherUser.avatar,
    unread_counts: {},
  });

  return res.status(201).json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.post('/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const message = await Message.create({
    ...req.body,
    conversation_id: req.params.id,
    sender_id: req.userId,
    status: 'sent',
  });

  const lastMsg =
    message.type === 'text'
      ? message.text || ''
      : message.type === 'invoice'
        ? `Invoice: ₹${message.invoice?.amount?.toLocaleString('en-IN') || 0}`
        : message.type === 'images'
          ? `Sent ${message.files?.length || 0} images`
          : `Sent a ${message.type}`;

  conversation.last_message = lastMsg;
  conversation.last_message_time = new Date();
  for (const participant of conversation.participants) {
    const pid = participant.toString();
    if (pid !== req.userId) {
      const current = conversation.unread_counts?.get(pid) || 0;
      conversation.unread_counts?.set(pid, current + 1);
    }
  }
  await conversation.save();

  const payload = message.toJSON();
  await publishChatEvent(`chat:${req.params.id}`, { type: 'message', message: payload });
  await publishChatEvent('chat:broadcast', {
    type: 'conversation_update',
    conversation_id: req.params.id,
    last_message: lastMsg,
    last_message_time: conversation.last_message_time,
    sender_id: req.userId,
  });

  return res.status(201).json({ message: payload });
});

router.post('/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  conversation.unread_counts?.set(req.userId!, 0);
  await conversation.save();

  await publishChatEvent(`chat:${req.params.id}`, {
    type: 'read',
    conversation_id: req.params.id,
    user_id: req.userId,
  });

  return res.json({ ok: true });
});

export default router;
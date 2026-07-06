import { Router } from 'express';
import { z } from 'zod';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { User } from '../models/User.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { publishChatEvent } from '../lib/redis.js';
import { normalizeUsernameQuery } from '../lib/username.js';
import { formatMessageForClient } from '../lib/messages.js';

const router = Router();

const createConversationSchema = z.object({
  project_id: z.string(),
  project_name: z.string(),
  other_user_id: z.string(),
});

const createGroupSchema = z.object({
  name: z.string().min(2).max(80),
  participant_ids: z.array(z.string()).min(1).max(20),
  project_id: z.string().optional(),
  project_name: z.string().optional(),
});

const addMembersSchema = z.object({
  participant_ids: z.array(z.string()).min(1).max(10),
});

const directChatSchema = z.object({
  other_user_id: z.string().optional(),
  username: z.string().optional(),
  project_id: z.string().optional(),
  project_name: z.string().optional(),
});

const removeMemberSchema = z.object({
  reason: z.enum(['harassment', 'violence', 'spam', 'scam', 'inappropriate_content', 'other']),
  reason_detail: z.string().max(500).optional(),
});

async function isGroupAdmin(conv: InstanceType<typeof Conversation>, userId: string) {
  if (conv.type !== 'group') return false;
  const user = await User.findById(userId);
  if (!user || user.role !== 'client') return false;
  const createdBy = conv.created_by?.toString();
  return createdBy === userId || !createdBy;
}

function getBlockedByMap(conv: InstanceType<typeof Conversation>) {
  const raw = conv.blocked_by as Map<string, boolean> | Record<string, boolean> | undefined;
  if (!raw) return new Map<string, boolean>();
  if (raw instanceof Map) return raw;
  return new Map(Object.entries(raw));
}

function isConversationBlocked(conv: InstanceType<typeof Conversation>, userId: string) {
  if (conv.type === 'group') {
    return { blocked: false, blockedByMe: false, blockedByPeer: false, otherId: '' };
  }
  const blocks = getBlockedByMap(conv);
  const otherId = conv.participants.find((p) => p.toString() !== userId)?.toString();
  if (!otherId) return { blocked: false, blockedByMe: false, blockedByPeer: false, otherId: '' };
  const blockedByMe = blocks.get(userId) === true;
  const blockedByPeer = blocks.get(otherId) === true;
  return {
    blocked: blockedByMe || blockedByPeer,
    blockedByMe,
    blockedByPeer,
    otherId,
  };
}

async function publishBlockStatus(
  conv: InstanceType<typeof Conversation>,
  actorUserId: string,
  action: 'blocked' | 'unblocked',
) {
  const actor = await User.findById(actorUserId);
  const actorName = actor?.full_name || 'User';

  for (const participant of conv.participants) {
    const pid = participant.toString();
    const { blockedByMe, blockedByPeer } = isConversationBlocked(conv, pid);
    const payload = {
      type: 'block_status',
      conversation_id: conv._id.toString(),
      action,
      blocker_user_id: actorUserId,
      blocker_name: actorName,
      blocked_by_me: blockedByMe,
      blocked_by_peer: blockedByPeer,
      is_blocked: blockedByMe || blockedByPeer,
    };
    await publishChatEvent(`user:${pid}`, payload);
    await publishChatEvent(`chat:${conv.id}`, payload);
  }
}

async function publishConversationToParticipants(
  conversation: InstanceType<typeof Conversation>,
  eventType: 'conversation_created' | 'conversation_updated',
) {
  for (const participant of conversation.participants) {
    const pid = participant.toString();
    const formatted = await formatConversation(conversation, pid);
    await publishChatEvent(`user:${pid}`, {
      type: eventType,
      conversation: formatted,
    });
  }
}

function groupAvatarUrl(name: string) {
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&background=7c3aed&color=fff&bold=true`;
}

export async function formatConversation(conv: InstanceType<typeof Conversation>, userId: string) {
  const json = conv.toJSON() as Record<string, unknown>;
  const unreadMap = conv.unread_counts as Map<string, number> | Record<string, number>;
  const unread =
    unreadMap instanceof Map
      ? unreadMap.get(userId) || 0
      : (unreadMap as Record<string, number>)?.[userId] || 0;

  const { blockedByMe, blockedByPeer } = isConversationBlocked(conv, userId);

  if (conv.type === 'group') {
    const memberDocs = await User.find({ _id: { $in: conv.participants } });
    const members = memberDocs.map((u) => {
      const uj = u.toJSON() as Record<string, unknown>;
      return {
        id: uj.id as string,
        full_name: uj.full_name as string,
        username: uj.username as string,
        avatar: uj.avatar as string,
        role: uj.role as string,
      };
    });
    const groupName = conv.name || 'Group';
    return {
      id: json.id,
      type: 'group' as const,
      name: groupName,
      avatar: conv.avatar || groupAvatarUrl(groupName),
      project_id: json.project_id,
      project_name: conv.project_name || groupName,
      members,
      member_count: members.length,
      other_user: groupName,
      other_user_id: '',
      other_user_avatar: conv.avatar || groupAvatarUrl(groupName),
      last_message: json.last_message,
      last_message_time: json.last_message_time,
      unread_count: unread,
      online: false,
      online_count: 0,
      blocked_by_me: false,
      blocked_by_peer: false,
      is_blocked: false,
      created_by: conv.created_by?.toString() || '',
      is_admin: (await isGroupAdmin(conv, userId)),
    };
  }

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
    type: 'direct' as const,
    project_id: json.project_id,
    project_name: json.project_name,
    other_user: otherUser,
    other_user_id: otherId || '',
    other_user_avatar: otherAvatar,
    last_message: json.last_message,
    last_message_time: json.last_message_time,
    unread_count: unread,
    online: false,
    blocked_by_me: blockedByMe,
    blocked_by_peer: blockedByPeer,
    is_blocked: blockedByMe || blockedByPeer,
  };
}

router.post('/groups', requireAuth, async (req: AuthRequest, res) => {
  const creator = await User.findById(req.userId);
  if (!creator || creator.role !== 'client') {
    return res.status(403).json({ error: 'Only clients can create groups' });
  }

  const parsed = createGroupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const uniqueIds = [...new Set(parsed.data.participant_ids.filter((id) => id !== req.userId))];
  const users = await User.find({ _id: { $in: uniqueIds } });
  if (users.length !== uniqueIds.length) {
    return res.status(400).json({ error: 'One or more users not found' });
  }

  const groupName = parsed.data.name.trim();
  const participantIds = [req.userId!, ...uniqueIds];

  const conversation = await Conversation.create({
    type: 'group',
    name: groupName,
    avatar: groupAvatarUrl(groupName),
    created_by: req.userId,
    project_id: parsed.data.project_id || `group-${Date.now()}`,
    project_name: parsed.data.project_name || groupName,
    participants: participantIds,
    other_user: groupName,
    other_user_avatar: groupAvatarUrl(groupName),
    unread_counts: {},
  });

  await publishConversationToParticipants(conversation, 'conversation_created');

  return res.status(201).json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.post('/direct', requireAuth, async (req: AuthRequest, res) => {
  const parsed = directChatSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { other_user_id, username, project_id, project_name } = parsed.data;
  if (!other_user_id && !username) {
    return res.status(400).json({ error: 'Provide other_user_id or username' });
  }

  let otherUser = other_user_id ? await User.findById(other_user_id) : null;
  if (!otherUser && username) {
    otherUser = await User.findOne({ username: normalizeUsernameQuery(username) });
  }
  if (!otherUser || otherUser._id.toString() === req.userId) {
    return res.status(404).json({ error: 'User not found' });
  }

  const resolvedProjectId = project_id || `direct-${[req.userId, otherUser._id.toString()].sort().join('-')}`;
  const resolvedProjectName = project_name || (project_id ? 'Project chat' : 'Direct message');

  const existing = await Conversation.findOne({
    type: { $ne: 'group' },
    project_id: resolvedProjectId,
    participants: { $all: [req.userId, otherUser._id] },
  });

  if (existing) {
    return res.json({ conversation: await formatConversation(existing, req.userId!) });
  }

  const conversation = await Conversation.create({
    type: 'direct',
    project_id: resolvedProjectId,
    project_name: resolvedProjectName,
    participants: [req.userId, otherUser._id],
    other_user: otherUser.full_name,
    other_user_avatar: otherUser.avatar,
    unread_counts: {},
  });

  await publishConversationToParticipants(conversation, 'conversation_created');

  return res.status(201).json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const conversations = await Conversation.find({ participants: req.userId }).sort({
    last_message_time: -1,
  });
  const formatted = await Promise.all(conversations.map((c) => formatConversation(c, req.userId!)));
  return res.json({ conversations: formatted });
});

router.post('/:id/members', requireAuth, async (req: AuthRequest, res) => {
  const parsed = addMembersSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  if (conversation.type !== 'group') {
    return res.status(400).json({ error: 'Members can only be added to group chats' });
  }

  const actor = await User.findById(req.userId);
  if (!actor || actor.role !== 'client') {
    return res.status(403).json({ error: 'Only clients can add members to groups' });
  }

  const existingIds = new Set(conversation.participants.map((p) => p.toString()));
  const newIds = [...new Set(parsed.data.participant_ids.filter((id) => id !== req.userId && !existingIds.has(id)))];

  if (newIds.length === 0) {
    return res.json({ conversation: await formatConversation(conversation, req.userId!) });
  }

  const users = await User.find({ _id: { $in: newIds } });
  if (users.length !== newIds.length) {
    return res.status(400).json({ error: 'One or more users not found' });
  }

  for (const user of users) {
    conversation.participants.push(user._id);
  }
  await conversation.save();

  await publishConversationToParticipants(conversation, 'conversation_updated');

  return res.json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.get('/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const messages = await Message.find({ conversation_id: req.params.id }).sort({ created_at: 1 });
  return res.json({ messages: messages.map((m) => formatMessageForClient(m)) });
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
    type: 'direct',
    project_id: parsed.data.project_id,
    project_name: parsed.data.project_name,
    participants: [req.userId, otherUser._id],
    other_user: otherUser.full_name,
    other_user_avatar: otherUser.avatar,
    unread_counts: {},
  });

  await publishConversationToParticipants(conversation, 'conversation_created');

  return res.status(201).json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.post('/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const { blocked, blockedByMe, blockedByPeer } = isConversationBlocked(conversation, req.userId!);
  if (blocked) {
    const msg = blockedByMe
      ? 'You have blocked this user. Unblock to send messages.'
      : 'You cannot send messages. This user has blocked you.';
    return res.status(403).json({ error: msg, code: 'blocked' });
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
  const messageEvent = { type: 'message', message: payload };
  await publishChatEvent(`chat:${req.params.id}`, messageEvent);
  for (const participant of conversation.participants) {
    const pid = participant.toString();
    if (pid !== req.userId) {
      await publishChatEvent(`user:${pid}`, messageEvent);
    }
  }
  await publishChatEvent('chat:broadcast', {
    type: 'conversation_update',
    conversation_id: req.params.id,
    last_message: lastMsg,
    last_message_time: conversation.last_message_time,
    sender_id: req.userId,
  });

  return res.status(201).json({ message: formatMessageForClient(message) });
});

router.post('/:id/messages/:messageId/delete', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  const message = await Message.findOne({
    _id: req.params.messageId,
    conversation_id: req.params.id,
  });
  if (!message) {
    return res.status(404).json({ error: 'Message not found' });
  }
  if (message.is_deleted) {
    return res.json({ message: formatMessageForClient(message) });
  }

  const isSender = message.sender_id === req.userId;
  const adminCanDelete =
    conversation.type === 'group' && (await isGroupAdmin(conversation, req.userId!));

  if (!isSender && !adminCanDelete) {
    return res.status(403).json({ error: 'You can only delete your own messages' });
  }

  message.is_deleted = true;
  message.deleted_at = new Date();
  message.deleted_by = req.userId!;
  if (adminCanDelete && !isSender) {
    message.deleted_reason = 'removed_by_admin';
  }
  await message.save();

  const sanitized = formatMessageForClient(message);
  const deleteEvent = {
    type: 'message_deleted',
    message: sanitized,
    conversation_id: req.params.id,
  };

  await publishChatEvent(`chat:${req.params.id}`, deleteEvent);
  for (const participant of conversation.participants) {
    await publishChatEvent(`user:${participant.toString()}`, deleteEvent);
  }

  if (conversation.last_message && !conversation.last_message.startsWith('Invoice:')) {
    const recent = await Message.find({ conversation_id: req.params.id, is_deleted: { $ne: true } })
      .sort({ created_at: -1 })
      .limit(1);
    conversation.last_message = recent[0]
      ? recent[0].type === 'text'
        ? recent[0].text || 'Message'
        : 'Message'
      : 'Message deleted';
    await conversation.save();
  }

  return res.json({ message: sanitized });
});

router.post('/:id/members/:userId/remove', requireAuth, async (req: AuthRequest, res) => {
  const parsed = removeMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  if (parsed.data.reason === 'other' && (!parsed.data.reason_detail || parsed.data.reason_detail.trim().length < 10)) {
    return res.status(400).json({ error: 'Please provide details (at least 10 characters) when selecting Other' });
  }

  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  if (conversation.type !== 'group') {
    return res.status(400).json({ error: 'Members can only be removed from group chats' });
  }

  if (!(await isGroupAdmin(conversation, req.userId!))) {
    return res.status(403).json({ error: 'Only the group admin (client) can remove members' });
  }

  const targetUserId = req.params.userId;
  if (targetUserId === req.userId) {
    return res.status(400).json({ error: 'You cannot remove yourself from the group' });
  }

  const targetUser = await User.findById(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found' });
  }

  const participantIds = conversation.participants.map((p) => p.toString());
  if (!participantIds.includes(targetUserId)) {
    return res.status(400).json({ error: 'User is not in this group' });
  }

  const actor = await User.findById(req.userId);
  const reasonDetail = parsed.data.reason_detail?.trim() || '';

  conversation.participants = conversation.participants.filter((p) => p.toString() !== targetUserId);
  if (!conversation.removal_log) conversation.removal_log = [];
  conversation.removal_log.push({
    user_id: targetUserId,
    removed_by: req.userId!,
    reason: parsed.data.reason,
    reason_detail: reasonDetail,
    removed_at: new Date(),
  });

  const actorName = actor?.full_name || 'Admin';
  const systemText = `${actorName} removed ${targetUser.full_name} from the group`;
  const systemMessage = await Message.create({
    conversation_id: conversation.id,
    sender_id: 'system',
    type: 'system',
    text: systemText,
    status: 'sent',
  });

  conversation.last_message = systemText;
  conversation.last_message_time = new Date();
  await conversation.save();

  const systemPayload = formatMessageForClient(systemMessage);
  const messageEvent = { type: 'message', message: systemPayload };

  const removalEvent = {
    type: 'member_removed',
    conversation_id: conversation.id,
    removed_user_id: targetUserId,
    removed_user_name: targetUser.full_name,
    removed_by_id: req.userId,
    removed_by_name: actorName,
  };

  await publishChatEvent(`user:${targetUserId}`, {
    type: 'conversation_removed',
    conversation_id: conversation.id,
    removed_by_name: actorName,
    group_name: conversation.name || conversation.project_name,
  });

  await publishConversationToParticipants(conversation, 'conversation_updated');

  await publishChatEvent(`chat:${conversation.id}`, messageEvent);
  for (const participant of conversation.participants) {
    const pid = participant.toString();
    await publishChatEvent(`user:${pid}`, messageEvent);
    await publishChatEvent(`user:${pid}`, removalEvent);
  }

  return res.json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.post('/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  conversation.unread_counts?.set(req.userId!, 0);
  await conversation.save();

  const otherParticipantIds = conversation.participants
    .map((p) => p.toString())
    .filter((id) => id !== req.userId);

  await Message.updateMany(
    {
      conversation_id: req.params.id,
      sender_id: { $in: otherParticipantIds },
      status: { $in: ['sent', 'delivered'] },
    },
    { status: 'read' },
  );

  const readEvent = {
    type: 'messages_read',
    conversation_id: req.params.id,
    reader_id: req.userId,
  };

  await publishChatEvent(`chat:${req.params.id}`, readEvent);
  for (const senderId of otherParticipantIds) {
    await publishChatEvent(`user:${senderId}`, readEvent);
  }

  return res.json({ ok: true });
});

router.post('/:id/block', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  if (conversation.type === 'group') {
    return res.status(400).json({ error: 'Blocking is not available in group chats' });
  }

  const { blockedByMe } = isConversationBlocked(conversation, req.userId!);
  if (blockedByMe) {
    return res.json({ conversation: await formatConversation(conversation, req.userId!) });
  }

  if (!conversation.blocked_by) conversation.blocked_by = new Map();
  conversation.blocked_by.set(req.userId!, true);
  await conversation.save();

  await publishBlockStatus(conversation, req.userId!, 'blocked');

  return res.json({ conversation: await formatConversation(conversation, req.userId!) });
});

router.post('/:id/unblock', requireAuth, async (req: AuthRequest, res) => {
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation || !conversation.participants.some((p) => p.toString() === req.userId)) {
    return res.status(404).json({ error: 'Conversation not found' });
  }

  if (conversation.blocked_by) {
    conversation.blocked_by.delete(req.userId!);
  }
  await conversation.save();

  await publishBlockStatus(conversation, req.userId!, 'unblocked');

  return res.json({ conversation: await formatConversation(conversation, req.userId!) });
});

export default router;
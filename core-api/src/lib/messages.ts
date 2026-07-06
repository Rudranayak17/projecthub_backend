import type { MessageDoc } from '../models/Message.js';

export function formatMessageForClient(msg: MessageDoc | Record<string, unknown>) {
  const raw = typeof (msg as MessageDoc).toJSON === 'function' ? (msg as MessageDoc).toJSON() : { ...msg };
  const json = raw as Record<string, unknown>;

  if (json.is_deleted) {
    return {
      id: json.id,
      conversation_id: json.conversation_id,
      sender_id: json.sender_id,
      type: json.type,
      created_at: json.created_at,
      status: json.status,
      is_deleted: true,
      deleted_at: json.deleted_at,
    };
  }

  return json;
}

export function formatMessageForAudit(
  msg: MessageDoc | Record<string, unknown>,
  extras?: { sender_name?: string; deleted_by_name?: string },
) {
  const raw = typeof (msg as MessageDoc).toJSON === 'function' ? (msg as MessageDoc).toJSON() : { ...msg };
  const json = raw as Record<string, unknown>;

  return {
    ...json,
    sender_name: extras?.sender_name,
    deleted_by_name: extras?.deleted_by_name,
    created_at:
      json.created_at instanceof Date ? json.created_at.toISOString() : String(json.created_at ?? ''),
    deleted_at:
      json.deleted_at instanceof Date ? json.deleted_at.toISOString() : json.deleted_at ? String(json.deleted_at) : undefined,
  };
}
import type { Conversation } from './types';

export function conversationTitle(c: Conversation, myId: string | undefined) {
  if (c.kind !== 'direct') return c.title ?? 'Grup';
  const other = c.members?.find((m) => m.user_id !== myId);
  return other?.profile?.display_name ?? other?.profile?.username ?? 'Chat';
}

export function otherMember(c: Conversation, myId: string | undefined) {
  return c.kind === 'direct' ? c.members?.find((m) => m.user_id !== myId) : undefined;
}

export const CONVERSATION_SELECT =
  'id, kind, title, e2e, last_message_at, members:conversation_members(user_id, role, profile:profiles!conversation_members_profile_fk(username, display_name))';

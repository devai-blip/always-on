// Push title/body per notification type, in Indonesian or English. E2E content never appears.
export interface NotificationRow {
  type: string; body: string | null; post_id: string | null; conversation_id: string | null;
  call_id: string | null; live_id: string | null;
}

export function pushText(n: NotificationRow, actor: string, lang: 'id' | 'en') {
  const id = lang === 'id';
  const t: Record<string, [string, string]> = {
    follow: [actor, id ? 'mulai mengikutimu' : 'started following you'],
    follow_request: [actor, id ? 'ingin mengikutimu' : 'requested to follow you'],
    follow_accept: [actor, id ? 'menerima permintaan ikutimu' : 'accepted your follow request'],
    like: [actor, id ? 'menyukai postinganmu' : 'liked your post'],
    comment: [actor, (id ? 'berkomentar: ' : 'commented: ') + (n.body ?? '')],
    mention: [actor, (id ? 'menyebutmu: ' : 'mentioned you: ') + (n.body ?? '')],
    repost: [actor, id ? 'membagikan ulang postinganmu' : 'reposted your post'],
    message: [actor, id ? 'Pesan baru (terenkripsi)' : 'New message (encrypted)'],
    call: [actor, n.body ?? (id ? 'Panggilan masuk' : 'Incoming call')],
    live: [actor, (id ? 'sedang live: ' : 'is live: ') + (n.body ?? '')],
    story_reaction: [actor, id ? 'menanggapi story-mu' : 'reacted to your story'],
    report_update: ['Always On', n.body ?? ''],
    system: ['Always On', n.body ?? ''],
  };
  const [title, body] = t[n.type] ?? ['Always On', n.body ?? ''];
  const url = n.call_id ? `/call/${n.call_id}` : n.live_id ? `/live/${n.live_id}` : n.conversation_id ? `/chat/${n.conversation_id}`
    : n.post_id ? `/post/${n.post_id}` : '/notifications';
  return { title, body: body.slice(0, 180), url, urgent: n.type === 'call' };
}

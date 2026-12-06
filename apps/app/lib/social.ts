import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { supabase } from './supabase';
import { SITE_URL, webAppUrl } from './config';
import type { Media, Profile } from './types';

export interface PostMediaItem { position: number; image_path: string | null; media_id: string | null; width: number | null; height: number | null; alt: string | null; media?: Media | null }
export interface FullPost {
  id: string; author_id: string; kind: 'text' | 'photo' | 'short_video' | 'long_video' | 'repost'; title: string | null; body: string | null;
  media_id: string | null; visibility: string; created_at: string; published_at: string; like_count: number; dislike_count: number;
  comment_count: number; repost_count: number; view_count: number; is_sensitive: boolean; comments_enabled: boolean; hide_like_count: boolean;
  reply_to_id: string | null; repost_of_id: string | null; quote_of_id: string | null;
  author?: Pick<Profile, 'username' | 'display_name' | 'avatar_path'> & { is_verified?: boolean } | null;
  media?: Media | null; post_media?: PostMediaItem[];
  repost_of?: FullPost | null; quote_of?: FullPost | null;
  my_reaction?: 'like' | 'dislike' | null; saved?: boolean;
}

const BASE = 'id, author_id, kind, title, body, media_id, visibility, created_at, published_at, like_count, dislike_count, comment_count, repost_count, view_count, is_sensitive, comments_enabled, hide_like_count, reply_to_id, repost_of_id, quote_of_id, author:profiles!posts_author_profile_fk(username, display_name, avatar_path, is_verified), media:media!posts_media_fk(*), post_media(position, image_path, media_id, width, height, alt, media:media!post_media_media_id_fkey(*))';
export const POST_SELECT = `${BASE}, repost_of:repost_of_id(${BASE}), quote_of:quote_of_id(${BASE})`;

/** Adds my reaction and bookmark state to a list of posts. */
export async function decorate(posts: FullPost[]): Promise<FullPost[]> {
  const { data: u } = await supabase.auth.getUser();
  const uid = u.user?.id;
  const ids = posts.flatMap((p) => [p.id, p.repost_of?.id].filter(Boolean) as string[]);
  if (!uid || !ids.length) return posts;
  const [{ data: likes }, { data: saves }] = await Promise.all([
    supabase.from('post_likes').select('post_id, kind').eq('user_id', uid).in('post_id', ids),
    supabase.from('bookmarks').select('post_id').eq('user_id', uid).eq('list', 'saved').in('post_id', ids),
  ]);
  const lk = new Map((likes ?? []).map((l) => [l.post_id, l.kind as 'like' | 'dislike']));
  const sv = new Set((saves ?? []).map((s) => s.post_id));
  const dec = (p: FullPost): FullPost => ({ ...p, my_reaction: lk.get(p.id) ?? null, saved: sv.has(p.id), repost_of: p.repost_of ? dec(p.repost_of) : p.repost_of });
  return posts.map(dec);
}

export async function postsByIds(ids: string[]): Promise<FullPost[]> {
  if (!ids.length) return [];
  const { data } = await supabase.from('posts').select(POST_SELECT).in('id', ids);
  const map = new Map(((data ?? []) as unknown as FullPost[]).map((p) => [p.id, p]));
  return decorate(ids.map((id) => map.get(id)).filter(Boolean) as FullPost[]);
}

export async function react(postId: string, kind: 'like' | 'dislike', current: 'like' | 'dislike' | null | undefined) {
  const { data: u } = await supabase.auth.getUser();
  if (current === kind) await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', u.user!.id);
  else if (current) await supabase.from('post_likes').update({ kind }).eq('post_id', postId).eq('user_id', u.user!.id);
  else await supabase.from('post_likes').insert({ post_id: postId, kind });
}

export async function toggleSave(postId: string, saved: boolean, list: 'saved' | 'watch_later' = 'saved') {
  const { data: u } = await supabase.auth.getUser();
  if (saved) await supabase.from('bookmarks').delete().eq('post_id', postId).eq('user_id', u.user!.id).eq('list', list);
  else await supabase.from('bookmarks').insert({ post_id: postId, list });
}

export async function repost(postId: string) {
  const { error } = await supabase.from('posts').insert({ kind: 'repost', repost_of_id: postId });
  if (error) throw error;
}

export async function follow(userId: string) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('follows').insert({ follower_id: u.user!.id, followee_id: userId });
  if (error) throw error;
}
export async function unfollow(userId: string) {
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('follows').delete().eq('follower_id', u.user!.id).eq('followee_id', userId);
}
export async function block(userId: string) {
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('blocks').insert({ blocker_id: u.user!.id, blocked_id: userId });
  await supabase.from('follows').delete().or(`and(follower_id.eq.${u.user!.id},followee_id.eq.${userId}),and(follower_id.eq.${userId},followee_id.eq.${u.user!.id})`);
}
export async function unblock(userId: string) {
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('blocks').delete().eq('blocker_id', u.user!.id).eq('blocked_id', userId);
}
export async function mute(userId: string) { await supabase.from('mutes').upsert({ target_id: userId, scope: 'all' }); }
export async function unmute(userId: string) {
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('mutes').delete().eq('user_id', u.user!.id).eq('target_id', userId);
}

export async function report(targetType: string, targetId: string, targetUserId: string | null, reason: string, details?: string) {
  const { error } = await supabase.from('reports').insert({ target_type: targetType, target_id: targetId, target_user_id: targetUserId, reason, details: details || null });
  if (error) throw error;
}

export function appUrl(path: string) {
  return Platform.OS === 'web' ? webAppUrl(path) : `${SITE_URL || 'https://devai-blip.github.io/always-on'}${path}`;
}
export async function shareLink(path: string, title?: string) {
  const url = appUrl(path);
  if (Platform.OS === 'web') {
    const nav = navigator as Navigator & { share?: (d: { url: string; title?: string }) => Promise<void> };
    if (nav.share) { await nav.share({ url, title }).catch(() => {}); return 'shared'; }
    await Clipboard.setStringAsync(url);
    return 'copied';
  }
  await Share.share({ message: url, url, title });
  return 'shared';
}

/** Hidden words + sensitive filter, client-side for the reader's own settings. */
export function hiddenByWords(text: string | null | undefined, words: string[]) {
  if (!text || !words.length) return false;
  const t = text.toLowerCase();
  return words.some((w) => w.trim() && t.includes(w.trim().toLowerCase()));
}

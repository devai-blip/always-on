export interface Profile {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_path: string | null;
  is_private: boolean;
  onboarded: boolean;
}

export interface Media {
  id: string;
  owner_id: string;
  status: 'uploading' | 'queued' | 'processing' | 'ready' | 'failed';
  purpose: 'post' | 'short' | 'long' | 'live_replay';
  hls_path: string | null;
  poster_path: string | null;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  error: string | null;
  source_path: string | null;
}

export interface Post {
  id: string;
  author_id: string;
  kind: 'text' | 'photo' | 'short_video' | 'long_video';
  body: string | null;
  media_id: string | null;
  created_at: string;
  like_count: number;
  author?: Pick<Profile, 'username' | 'display_name'> | null;
  media?: Media | null;
}

export interface Conversation {
  id: string;
  kind: 'direct' | 'group' | 'channel';
  title: string | null;
  e2e: boolean;
  last_message_at: string | null;
  members?: { user_id: string; role: string; profile: Pick<Profile, 'username' | 'display_name'> | null }[];
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  sender_device_id: string | null;
  kind: 'e2e' | 'group' | 'text' | 'system';
  ciphertext: string | null;
  body: string | null;
  created_at: string;
  deleted_at: string | null;
  eph_pk: string | null;
  signature: string | null;
  sk_key_id: string | null;
  sk_iteration: number | null;
  epoch: number | null;
}

export interface Call {
  id: string;
  conversation_id: string;
  kind: 'voice' | 'video';
  started_by: string | null;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'declined';
  e2ee: boolean;
  created_at: string;
}

export interface LiveStream {
  id: string;
  host_id: string;
  title: string;
  status: 'starting' | 'live' | 'ended';
  viewer_count: number;
  created_at: string;
  host?: Pick<Profile, 'username' | 'display_name'> | null;
}

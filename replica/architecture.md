# Always On — architecture (v2, all free)

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| App | Expo SDK 58 + Expo Router (web, Android, iOS) | one codebase; web doubles as an installable PWA |
| Database, auth, storage, realtime | Supabase Free (Postgres 17, Singapore) | RLS on every table, Realtime for chat/typing/signalling, no server to run |
| Server code | Edge functions `push`, `signup` (Deno) | push delivery and email-free sign-up |
| Scheduled jobs | pg_cron | purges, expiry, cleanup |
| E2E crypto | `packages/e2ee` (libsodium) | AO-E2E v2, shared by every platform |
| Video | `workers/transcoder` (FFmpeg) on GitHub Actions cron or a Raspberry Pi | free compute; HLS output to Supabase, Backblaze B2 or the worker's disk |
| Calls & live | WebRTC peer-to-peer (mesh / star), free STUN, optional TURN | no SFU bill; LiveKit stays optional |
| Push | Web Push (VAPID, RFC 8291/8292) + Expo Push | both free; iPhone via PWA |
| Hosting | any static host (Cloudflare Pages, Netlify, GitHub Pages) or the single `always-on.html` | free |

## Data model (11 migrations)

- **Core:** profiles, account_private (birth date, age tier), follows (pending/active, bell), blocks, mutes, close_friends.
- **Content:** posts (text, photo, short, long, repost, quote; visibility public/followers/unlisted/private; scheduled), post_media (carousel), post_likes (like/dislike), hashtags, bookmarks, watch_history, stories, story_views.
- **Video:** media (chunked parts, edits, custom poster, external base URL, perceptual hash), transcode_jobs, image_hash_blocklist.
- **Chat:** user_identities, devices, device_prekeys, device_link_requests, conversations (direct/group/channel, member_epoch, disappear_seconds), conversation_members (role, accepted, pinned, archived, muted, read/delivered), messages (e2e pairwise or group sender-key envelopes), message_keys (deleted after delivery), conversation_invites, join_requests.
- **Calls & live:** calls, call_participants, live_streams, live_chat_messages.
- **Platform:** notifications, push_subscriptions, profile_settings, parent_links, reports, admins, account_deletions, rate_events, signup_attempts.

Access rules: RLS everywhere; column grants decide which columns a client may write (`20261206000008_hardening.sql`); API access to internal functions is revoked and helper functions answer only about the caller (`20261206000010_lockdown.sql`).

## AO-E2E v2

1. Each account has a master Ed25519 key; each device has X25519 + Ed25519 keys certified by it.
2. Each device publishes a signed X25519 prekey every week and keeps only the last three private halves.
3. Direct messages: a fresh ephemeral key per message, sealed to each recipient device's prekey; the envelope is signed by the sender device. Delivered keys are acknowledged and deleted from the server.
4. Groups and channels: sender keys (hash ratchet). The key is shared through pairwise messages and rotated when the member epoch changes (someone leaves or is removed).
5. New devices link by QR; the old device seals a history bundle for the new one.
6. Safety numbers: 60 digits from both master keys; key changes stop sending until confirmed.
7. Calls: signed hello/offer/answer (DTLS fingerprints) over private Realtime channels; media is DTLS-SRTP peer-to-peer.

## Flows

- **Upload:** `create_video_upload(parts)` → client uploads ≤45 MB parts (tus) → `finish_video_upload` checks every part → worker joins, checks hashes, applies edits, builds the HLS ladder (≤720p), uploads, `complete_transcode_job`.
- **Push:** insert into notifications → trigger → `pg_net` → `push` function (secret from Vault) → Web Push / Expo.
- **Sign-up:** `signup` function → confirmed account → client signs in → `complete_onboarding` (age gate).

## The parts that bite

- Peer-to-peer media: strict NATs need TURN (self-host coturn for free). Live is capped at 20 viewers per host.
- Supabase Free: 500 MB database, 1 GB storage, 2 GB egress, projects pause after a week without activity.
- GitHub Actions cron runs at most every few minutes; a Pi worker is faster.
- Browsers have no hardware keystore: on the web, device keys sit in the browser profile's localStorage and the message cache in IndexedDB, encrypted with a key kept there. Link the web only on your own computer and revoke lost devices; clearing site data removes the device.

## Build order (done)

1. Vertical slice: video, E2E chat, calls/live.
2. Must-haves: auth, profiles, feed, stories, shorts, long video, chat features, groups/channels, search, notifications, settings, safety, moderation, legal.
3. Free-tier fixes: forward secrecy, sender keys, push, chunked uploads, P2P, PWA, signup without email.
4. Next: comment threads, video stories, stickers/GIFs, voice-note transcripts, polls.

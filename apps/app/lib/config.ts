export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '';
/** Optional TURN relay for strict networks (e.g. your own coturn on a Raspberry Pi). STUN is free and built in. */
export const TURN_URL = process.env.EXPO_PUBLIC_TURN_URL ?? '';
export const TURN_USERNAME = process.env.EXPO_PUBLIC_TURN_USERNAME ?? '';
export const TURN_CREDENTIAL = process.env.EXPO_PUBLIC_TURN_CREDENTIAL ?? '';
export const configured = !!SUPABASE_URL && !!SUPABASE_ANON_KEY;
/** Path the web app is served under (GitHub Pages project site: /always-on), '' at a domain root. */
export const BASE_PATH = (process.env.EXPO_BASE_URL ?? '').replace(/\/$/, '');
/** Public address of the hosted web app; used for share links and sign-in redirects. */
export const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? '').replace(/\/$/, '');
/** Where the app runs right now if it is a real web address, else the public site. */
export function webAppUrl(path = '/') {
  const live = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol) && !/claudeusercontent|claude\.ai/.test(window.location.hostname);
  return (live ? window.location.origin + BASE_PATH : SITE_URL) + path;
}

/** Public URL of HLS output: the worker's own storage when set, else the Supabase video-hls bucket. */
export const hlsUrl = (path: string, base?: string | null) =>
  base ? `${base.replace(/\/$/, '')}/${path}` : `${SUPABASE_URL}/storage/v1/object/public/video-hls/${path}`;
export const imageUrl = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/images/${path}`;

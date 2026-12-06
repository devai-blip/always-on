import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { translate, type Lang, type TKey } from './i18n';

export const supabase = createClient(SUPABASE_URL || 'http://localhost:54321', SUPABASE_ANON_KEY || 'anon', {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

let lang: Lang = 'id';
export const setErrorLanguage = (l: Lang) => { lang = l; };

const CODES: [RegExp, TKey][] = [
  [/AGE_BELOW_MINIMUM/, 'err.age'], [/LIVE_ADULTS_ONLY/, 'err.liveAdults'], [/SLOW_DOWN/, 'err.slowDown'],
  [/RATE_LIMITED/, 'err.rate'], [/profiles_username_key|duplicate key.*username/, 'err.usernameTaken'],
  [/calls_one_open_per_conversation/, 'err.callOpen'], [/DM_NOT_ALLOWED/, 'err.dmNotAllowed'], [/CALLS_NOT_ALLOWED/, 'err.callsNotAllowed'],
  [/COMMENTS_OFF/, 'err.commentsOff'], [/COMMENTS_RESTRICTED/, 'err.commentsRestricted'], [/TEEN_ACCOUNT_PRIVATE/, 'err.teenPrivate'],
  [/NETWORK_UNREACHABLE|Failed to fetch|NetworkError|Load failed|Failed to send a request/, 'err.network'],
  [/provider is not enabled|Unsupported provider/, 'err.googleOff'], [/EMAIL_TAKEN|already registered|User already registered/, 'err.emailTaken'],
  [/EMAIL_INVALID/, 'err.emailInvalid'], [/PASSWORD_WEAK/, 'err.passwordWeak'], [/Invalid login credentials/, 'err.badLogin'],
  [/PARENT_CONTROLLED/, 'err.parent'], [/ACCOUNT_SUSPENDED/, 'err.suspended'], [/INVITE_INVALID/, 'err.invite'], [/\bblocked\b/, 'err.blocked'],
];

/** Turns a Postgres/PostgREST/function error into a sentence for the user. */
export function friendlyError(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err);
  for (const [re, key] of CODES) if (re.test(msg)) return translate(lang, key);
  return msg;
}

/** Calls an edge function and surfaces its JSON error code. */
export async function callFunction<T>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body: body as Record<string, unknown> });
  if (error) {
    // HTTP errors carry the Response; network failures (offline, blocked preview) carry the fetch error
    const ctx = (error as { context?: unknown }).context as { json?: () => Promise<{ error?: string }> } | undefined;
    if (typeof ctx?.json !== 'function') throw new Error('NETWORK_UNREACHABLE');
    const detail = await ctx.json().catch(() => null);
    throw new Error(detail?.error ?? error.message);
  }
  return data as T;
}

/** True when this page can reach the Always On server (false in sandboxed previews or offline). */
export async function serverReachable(): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: { apikey: SUPABASE_ANON_KEY }, signal: ctl.signal });
    clearTimeout(timer);
    return r.ok;
  } catch { return false; }
}

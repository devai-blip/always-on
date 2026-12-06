import { supabase } from './supabase';

export interface RoomAccess { url: string; token: string; room: string; e2ee: boolean }

export async function getRoomAccess(body: { call_id: string } | { live_id: string }): Promise<RoomAccess> {
  const { data, error } = await supabase.functions.invoke('livekit-token', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const detail = ctx ? await ctx.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  return data as RoomAccess;
}

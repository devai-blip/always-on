import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { initE2EE, startReceiving, type SetupState } from './e2ee';
import type { Profile } from './types';

interface SessionState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  e2ee: SetupState | 'loading';
  refreshProfile: () => Promise<void>;
  refreshE2EE: () => Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [e2ee, setE2ee] = useState<SetupState | 'loading'>('loading');

  const refreshProfile = async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (!uid) { setProfile(null); return; }
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile((data as Profile) ?? null);
  };
  const refreshE2EE = async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (uid) setE2ee(await initE2EE(uid).catch(() => 'needs-link' as const));
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setProfile(null); setE2ee('loading'); return; }
    refreshProfile();
    refreshE2EE();
  }, [session?.user.id]);

  // one realtime subscription for incoming encrypted messages, once the device is ready
  useEffect(() => {
    if (e2ee !== 'ready') return;
    return startReceiving();
  }, [e2ee]);

  return (
    <Ctx.Provider value={{ loading, session, profile, e2ee, refreshProfile, refreshE2EE }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

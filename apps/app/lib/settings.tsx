import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, setErrorLanguage } from './supabase';
import { palettes, ThemeContext } from './theme';
import { LangContext, type Lang } from './i18n';

export interface Settings {
  dm_policy: 'everyone' | 'following' | 'nobody';
  comment_policy: 'everyone' | 'following' | 'nobody';
  mention_policy: 'everyone' | 'following' | 'nobody';
  call_policy: 'everyone' | 'following' | 'nobody';
  show_last_seen: boolean;
  read_receipts: boolean;
  hide_sensitive: boolean;
  hidden_words: string[];
  notify: Record<string, boolean>;
  daily_limit_minutes: number | null;
  theme: 'dark' | 'light' | 'system';
  language: Lang;
}
export const DEFAULT_SETTINGS: Settings = {
  dm_policy: 'everyone', comment_policy: 'everyone', mention_policy: 'everyone', call_policy: 'everyone',
  show_last_seen: true, read_receipts: true, hide_sensitive: true, hidden_words: [],
  notify: { like: true, comment: true, follow: true, mention: true, message: true, call: true, live: true },
  daily_limit_minutes: null, theme: 'dark', language: 'id',
};

const Ctx = createContext<{ settings: Settings; update: (p: Partial<Settings>) => Promise<void>; reload: () => Promise<void> }>({
  settings: DEFAULT_SETTINGS, update: async () => {}, reload: async () => {},
});
export const useSettings = () => useContext(Ctx);

/** Loads settings for the signed-in user (local copy before sign-in), provides theme + language. */
export function SettingsProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const system = useColorScheme();

  const reload = async () => {
    const local = await AsyncStorage.getItem('ao.settings');
    let s: Settings = { ...DEFAULT_SETTINGS, ...(local ? JSON.parse(local) : {}) };
    if (userId) {
      const { data } = await supabase.from('profile_settings').select('*').eq('user_id', userId).maybeSingle();
      if (data) s = { ...s, ...data };
    }
    setSettings(s);
  };
  useEffect(() => { reload(); }, [userId]);

  const update = async (p: Partial<Settings>) => {
    const next = { ...settings, ...p };
    if (userId) {
      const { error } = await supabase.from('profile_settings').upsert({ user_id: userId, ...next });
      if (error) throw error;
    }
    setSettings(next);
    await AsyncStorage.setItem('ao.settings', JSON.stringify({ theme: next.theme, language: next.language }));
  };

  const mode = settings.theme === 'system' ? (system === 'light' ? 'light' : 'dark') : settings.theme;
  const theme = useMemo(() => ({ colors: palettes[mode], mode }), [mode]);
  setErrorLanguage(settings.language);
  return (
    <Ctx.Provider value={{ settings, update, reload }}>
      <ThemeContext.Provider value={theme}>
        <LangContext.Provider value={settings.language}>{children}</LangContext.Provider>
      </ThemeContext.Provider>
    </Ctx.Provider>
  );
}

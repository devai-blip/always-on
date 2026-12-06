import { useState } from 'react';
import { friendlyError } from '@/lib/supabase';
import { useSettings, type Settings } from '@/lib/settings';
import { useT } from '@/lib/i18n';

/** Saves one settings change, shows the server's reason if it is refused (e.g. family pairing limits). */
export function useSettingSaver() {
  const { settings, update } = useSettings();
  const [error, setError] = useState<string | null>(null);
  const set = async (p: Partial<Settings>) => {
    setError(null);
    try { await update(p); } catch (e) { setError(friendlyError(e)); }
  };
  return { settings, set, error };
}
export function usePolicyOptions() {
  const t = useT();
  return [
    { value: 'everyone' as const, label: t('common.everyone') },
    { value: 'following' as const, label: t('common.following') },
    { value: 'nobody' as const, label: t('common.nobody') },
  ];
}

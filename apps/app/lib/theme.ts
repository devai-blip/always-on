// Always On design tokens. Every pair used for text passes WCAG AA (checked by script, see replica/brand.md).
import { createContext, useContext, useMemo } from 'react';
import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

const dark = {
  bg: '#0E0F12', surface: '#17191E', surfaceRaised: '#20232A', border: '#2C3038',
  text: '#F2F3F5', textMuted: '#9AA1AD', accent: '#FFB020', accentText: '#FFB020', onAccent: '#1A1203',
  danger: '#FF6B6B', success: '#3DD68C', live: '#FF4D6D', bubbleMine: '#3A2C0A', bubbleTheirs: '#20232A',
  overlay: 'rgba(0,0,0,0.6)', link: '#FFB020',
};
const light: typeof dark = {
  bg: '#FFFFFF', surface: '#F2F3F5', surfaceRaised: '#E7E9ED', border: '#D5D9E0',
  text: '#121316', textMuted: '#5B6270', accent: '#FFB020', accentText: '#9A5B00', onAccent: '#1A1203',
  danger: '#C62828', success: '#1B7F4B', live: '#D61F45', bubbleMine: '#FFE7B3', bubbleTheirs: '#F2F3F5',
  overlay: 'rgba(0,0,0,0.45)', link: '#9A5B00',
};
export type Colors = typeof dark;
export const palettes = { dark, light };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;
export const font = { xs: 12, sm: 14, md: 16, lg: 20, xl: 28 } as const;

export const ThemeContext = createContext<{ colors: Colors; mode: 'dark' | 'light' }>({ colors: dark, mode: 'dark' });
export const useColors = () => useContext(ThemeContext).colors;
export const useThemeMode = () => useContext(ThemeContext).mode;

/** Styles that follow the active theme: const useS = makeStyles((c) => ({ box: { backgroundColor: c.surface } })). */
export function makeStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(fn: (c: Colors) => T) {
  return (): T => {
    const c = useColors();
    return useMemo(() => StyleSheet.create(fn(c)) as T, [c]);
  };
}

/** Legacy static colours (dark) for code that does not need theming. */
export const color = dark;

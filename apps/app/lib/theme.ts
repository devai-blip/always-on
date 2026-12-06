// Always On design tokens. Every pair used for text passes WCAG AA (checked by script, see replica/brand.md).
// Brand: "signal amber" warming into coral — the always-on light.
import { createContext, useContext, useMemo } from 'react';
import { Platform, StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

const dark = {
  bg: '#0A0B0F', surface: '#14161C', surfaceRaised: '#1D2028', border: '#272B34',
  text: '#F4F5F7', textMuted: '#9CA3AF', accent: '#FFB020', accentText: '#FFB82E', onAccent: '#1A1203',
  danger: '#FF6B6B', success: '#3DD68C', live: '#FF4D6D', bubbleMine: '#3A2C0A', bubbleTheirs: '#1D2028',
  overlay: 'rgba(0,0,0,0.6)', link: '#FFB82E', glass: 'rgba(20,22,28,0.82)', glow: 'rgba(255,140,40,0.16)',
};
const light: typeof dark = {
  bg: '#FAFAF8', surface: '#FFFFFF', surfaceRaised: '#F1F2F4', border: '#E4E6EA',
  text: '#121316', textMuted: '#5B6270', accent: '#FFB020', accentText: '#9A5B00', onAccent: '#1A1203',
  danger: '#C62828', success: '#1B7F4B', live: '#D61F45', bubbleMine: '#FFE7B3', bubbleTheirs: '#FFFFFF',
  overlay: 'rgba(0,0,0,0.45)', link: '#9A5B00', glass: 'rgba(255,255,255,0.86)', glow: 'rgba(255,150,40,0.14)',
};
export type Colors = typeof dark;
export const palettes = { dark, light };

/** Amber → coral → rose: buttons, story rings, my chat bubbles, active tabs. Dark text (#1A1203) stays AA on every stop. */
export const gradient = { brand: ['#FFC23D', '#FF8A2B', '#FF5A5F'] as const, soft: ['rgba(255,194,61,0.18)', 'rgba(255,90,95,0.10)'] as const };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const font = { xs: 12, sm: 14, md: 16, lg: 20, xl: 28, xxl: 40 } as const;
export const family = Platform.select({ web: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', default: undefined });

/** Soft elevation that reads in both themes. */
export const shadow = (level: 1 | 2 | 3 = 1): ViewStyle => ({
  boxShadow: ['0 1px 2px rgba(0,0,0,0.18)', '0 8px 24px rgba(0,0,0,0.22)', '0 18px 50px rgba(0,0,0,0.32)'][level - 1],
} as ViewStyle);
export const glowShadow = { boxShadow: '0 10px 28px rgba(255,122,47,0.35)' } as ViewStyle;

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

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Easing, Image, Modal, Pressable, ScrollView, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { family, font, glowShadow, gradient, makeStyles, radius, shadow, space, useColors } from '@/lib/theme';
import { imageUrl } from '@/lib/config';
import { useT } from '@/lib/i18n';

export function Screen({ children, style, padded = true, scroll = false, edges }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean; scroll?: boolean; edges?: ('top' | 'left' | 'right' | 'bottom')[];
}) {
  const s = useS();
  const inner = scroll
    ? <ScrollView contentContainerStyle={[padded && { padding: space.lg }, s.narrow, { gap: space.lg, paddingBottom: space.xxl }]}>{children}</ScrollView>
    : <View style={[{ flex: 1 }, padded && { padding: space.lg }]}>{children}</View>;
  return <SafeAreaView style={[s.screen, style]} edges={edges ?? ['left', 'right']}><Glow />{inner}</SafeAreaView>;
}

/** Warm light that falls from the top of every screen. */
export function Glow({ height = 280 }: { height?: number }) {
  const c = useColors();
  return <LinearGradient pointerEvents="none" colors={[c.glow, 'transparent']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height }} />;
}

/** Brand gradient fill. */
export function Gradient({ children, style, colors = gradient.brand }: { children?: ReactNode; style?: StyleProp<ViewStyle>; colors?: readonly [string, string, ...string[]] }) {
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={style}>{children}</LinearGradient>;
}

/** The Always On mark: an open ring with a live dot that gently pulses. */
export function LogoMark({ size = 36, animated = true, plate = true }: { size?: number; animated?: boolean; plate?: boolean }) {
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!animated) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.35, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [animated]);
  const ring = (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Path d="M 340.4 141.6 A 150 150 0 1 0 395.2 222.0" fill="none" stroke="#FFB020" strokeWidth={56} strokeLinecap="round" />
      <Circle cx={256} cy={256} r={46} fill="#F2F3F5" />
    </Svg>
  );
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.27, backgroundColor: plate ? '#0A0B0F' : 'transparent', overflow: 'hidden' }}
      accessibilityLabel="Always On">
      {ring}
      <Animated.View style={{ position: 'absolute', left: size * (330 / 512), top: size * (122 / 512), width: size * (76 / 512), height: size * (76 / 512),
        borderRadius: size, backgroundColor: '#FFB020', opacity: pulse }} />
    </View>
  );
}

/** Logo + wordmark for headers. */
export function Brand({ size = 28 }: { size?: number }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <LogoMark size={size} />
      <Text style={{ color: c.text, fontSize: size * 0.72, fontWeight: '800', letterSpacing: -0.6, fontFamily: family }}>
        Always<Text style={{ color: c.accentText }}> On</Text>
      </Text>
    </View>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useS();
  return <Text style={[s.title, style]} accessibilityRole="header">{children}</Text>;
}

export function Body({ children, muted, style, numberOfLines, bold }: {
  children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number; bold?: boolean;
}) {
  const s = useS();
  return <Text numberOfLines={numberOfLines} style={[s.body, muted && s.muted, bold && { fontWeight: '700' }, style]}>{children}</Text>;
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, style, icon, small }: {
  title: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; icon?: ReactNode; small?: boolean;
}) {
  const s = useS();
  const c = useColors();
  const box = { primary: glowShadow, secondary: { backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border },
    ghost: { backgroundColor: 'transparent' }, danger: { backgroundColor: c.danger } }[variant];
  const txt = { primary: c.onAccent, secondary: c.text, ghost: c.accentText, danger: '#fff' }[variant];
  const content = loading ? <ActivityIndicator color={txt} /> : (
    <View style={s.row}>{icon}<Text style={[s.buttonText, small && { fontSize: font.sm }, { color: txt }]}>{title}</Text></View>
  );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [s.button, small && { minHeight: 38, paddingHorizontal: space.md }, box, (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }, style]}>
      {variant === 'primary' ? (
        <Gradient style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.pill }]} />
      ) : null}
      {content}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, style }: { icon: ReactNode; onPress?: () => void; label: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [{ padding: space.xs, opacity: pressed ? 0.6 : 1 }, style]}>{icon}</Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string; error?: string | null }) {
  const s = useS();
  const c = useColors();
  const [focus, setFocus] = useState(false);
  const { label, error, style, onFocus, onBlur, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={c.textMuted} accessibilityLabel={label ?? rest.placeholder}
        onFocus={(e) => { setFocus(true); onFocus?.(e); }} onBlur={(e) => { setFocus(false); onBlur?.(e); }}
        style={[s.input, focus && { borderColor: c.accent, boxShadow: '0 0 0 3px rgba(255,176,32,0.18)' } as TextStyle, error ? { borderColor: c.danger } : null, style]} {...rest} />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors();
  return children ? (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: 'rgba(255,107,107,0.12)', borderRadius: radius.md, padding: space.md,
      borderWidth: 1, borderColor: 'rgba(255,107,107,0.35)' }}>
      <Ionicons name="alert-circle" size={18} color={c.danger} />
      <Text style={{ color: c.danger, fontSize: font.sm, flex: 1, lineHeight: 20 }} accessibilityLiveRegion="polite">{children}</Text>
    </View>
  ) : null;
}
export function Notice({ children }: { children: ReactNode }) {
  const c = useColors();
  return children ? (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: 'rgba(61,214,140,0.12)', borderRadius: radius.md, padding: space.md,
      borderWidth: 1, borderColor: 'rgba(61,214,140,0.35)' }}>
      <Ionicons name="checkmark-circle" size={18} color={c.success} />
      <Text style={{ color: c.success, fontSize: font.sm, flex: 1, lineHeight: 20 }} accessibilityLiveRegion="polite">{children}</Text>
    </View>
  ) : null;
}

export function Center({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg }}>{children}</View>;
}

export function Loading() {
  const c = useColors();
  return <Center><ActivityIndicator color={c.accent} /></Center>;
}

export function Empty({ title, hint, action, icon = 'sparkles' }: { title: string; hint?: string; action?: ReactNode; icon?: keyof typeof Ionicons.glyphMap }) {
  const s = useS();
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
      <Gradient colors={gradient.soft} style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}>
        <Gradient style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={26} color="#1A1203" />
        </Gradient>
      </Gradient>
      <Text style={[s.body, { fontWeight: '600', textAlign: 'center' }]}>{title}</Text>
      {hint ? <Text style={[s.body, s.muted, { textAlign: 'center' }]}>{hint}</Text> : null}
      {action}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useS();
  return <View style={[s.card, style]}>{children}</View>;
}

export function Avatar({ path, name, size = 40, ring }: { path?: string | null; name?: string | null; size?: number; ring?: boolean }) {
  const c = useColors();
  const initials = (name ?? '?').trim().slice(0, 1).toUpperCase();
  const hue = [...(name ?? '?')].reduce((a, ch) => (a + ch.charCodeAt(0)) % 360, 0);
  const inner = ring ? size - 6 : size;
  const face = (
    <View style={{ width: inner, height: inner, borderRadius: inner / 2, overflow: 'hidden', backgroundColor: `hsl(${hue}, 32%, 26%)`,
      alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 2 : 0, borderColor: c.bg }} accessibilityLabel={name ?? undefined}>
      {path ? <Image source={{ uri: imageUrl(path) }} style={{ width: inner, height: inner }} />
        : <Text style={{ color: '#fff', fontWeight: '800', fontSize: inner * 0.42, fontFamily: family }}>{initials}</Text>}
    </View>
  );
  if (!ring) return face;
  return <Gradient style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>{face}</Gradient>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ paddingHorizontal: space.lg, paddingVertical: 9, borderRadius: radius.pill, overflow: 'hidden',
              backgroundColor: on ? 'transparent' : c.surface, borderWidth: 1, borderColor: on ? 'transparent' : c.border }}>
            {on ? <Gradient style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
            <Text style={{ color: on ? c.onAccent : c.text, fontWeight: '700', fontFamily: family }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function ToggleRow({ label, value, onChange, hint, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  const s = useS();
  const c = useColors();
  return (
    <View style={s.settingRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.body}>{label}</Text>
        {hint ? <Text style={[s.muted, { fontSize: font.sm }]}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.accent, false: c.border }} thumbColor="#fff"
        accessibilityLabel={label} />
    </View>
  );
}

export function ChoiceRow<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const s = useS();
  return (
    <View style={{ gap: space.sm }}>
      <Text style={s.label}>{label}</Text>
      <Segmented value={value} options={options} onChange={onChange} />
    </View>
  );
}

export function LinkRow({ label, onPress, icon, danger }: { label: string; onPress: () => void; icon?: ReactNode; danger?: boolean }) {
  const s = useS();
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.settingRow, pressed && { opacity: 0.7 }]}>
      {icon}
      <Text style={[s.body, { flex: 1 }, danger && { color: c.danger }]}>{label}</Text>
      <Text style={s.muted}>›</Text>
    </Pressable>
  );
}

export interface MenuItem { label: string; onPress: () => void; danger?: boolean }

/** Bottom sheet with a list of actions. */
export function Menu({ visible, onClose, items, title }: { visible: boolean; onClose: () => void; items: MenuItem[]; title?: string }) {
  const s = useS();
  const c = useColors();
  const t = useT();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <Pressable style={[s.backdrop, { backgroundColor: c.overlay }]} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          {title ? <Text style={[s.muted, { padding: space.md }]}>{title}</Text> : null}
          {items.map((i) => (
            <Pressable key={i.label} onPress={() => { onClose(); i.onPress(); }} style={({ pressed }) => [s.sheetItem, pressed && { backgroundColor: c.surfaceRaised }]}>
              <Text style={[s.body, i.danger && { color: c.danger }]}>{i.label}</Text>
            </Pressable>
          ))}
          <Pressable onPress={onClose} style={s.sheetItem}><Text style={[s.body, s.muted]}>{t('common.cancel')}</Text></Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function useMenu() {
  const [state, setState] = useState<{ items: MenuItem[]; title?: string } | null>(null);
  return {
    open: (items: MenuItem[], title?: string) => setState({ items, title }),
    element: <Menu visible={!!state} items={state?.items ?? []} title={state?.title} onClose={() => setState(null)} />,
  };
}

export const useS = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  narrow: { maxWidth: 720, width: '100%', alignSelf: 'center' },
  title: { color: c.text, fontSize: font.xl, fontWeight: '800', letterSpacing: -0.6, fontFamily: family },
  body: { color: c.text, fontSize: font.md, lineHeight: 23, fontFamily: family },
  muted: { color: c.textMuted },
  label: { color: c.textMuted, fontSize: font.sm, fontWeight: '600', fontFamily: family },
  button: { minHeight: 50, borderRadius: radius.pill, paddingHorizontal: space.xl, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buttonText: { fontSize: font.md, fontWeight: '700', fontFamily: family },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { minHeight: 50, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
    color: c.text, paddingHorizontal: space.lg, fontSize: font.md, fontFamily: family },
  error: { color: c.danger, fontSize: font.sm },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: c.border, ...shadow(1) },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: c.border },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingBottom: space.xl, paddingTop: space.sm,
    maxWidth: 560, width: '100%', alignSelf: 'center', borderWidth: 1, borderColor: c.border, ...shadow(3) },
  sheetItem: { paddingVertical: 14, paddingHorizontal: space.xl },
}));

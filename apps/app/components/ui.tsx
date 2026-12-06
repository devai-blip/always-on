import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Image, Modal, Pressable, ScrollView, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { font, makeStyles, radius, space, useColors } from '@/lib/theme';
import { imageUrl } from '@/lib/config';
import { useT } from '@/lib/i18n';

export function Screen({ children, style, padded = true, scroll = false, edges }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean; scroll?: boolean; edges?: ('top' | 'left' | 'right' | 'bottom')[];
}) {
  const s = useS();
  const inner = scroll
    ? <ScrollView contentContainerStyle={[padded && { padding: space.lg }, s.narrow, { gap: space.lg }]}>{children}</ScrollView>
    : <View style={[{ flex: 1 }, padded && { padding: space.lg }]}>{children}</View>;
  return <SafeAreaView style={[s.screen, style]} edges={edges ?? ['left', 'right']}>{inner}</SafeAreaView>;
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
  const box = { primary: { backgroundColor: c.accent }, secondary: { backgroundColor: c.surfaceRaised, borderWidth: 1, borderColor: c.border },
    ghost: { backgroundColor: 'transparent' }, danger: { backgroundColor: c.danger } }[variant];
  const txt = { primary: c.onAccent, secondary: c.text, ghost: c.accentText, danger: '#fff' }[variant];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [s.button, small && { minHeight: 36, paddingHorizontal: space.md }, box, (disabled || loading) && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style]}>
      {loading ? <ActivityIndicator color={txt} /> : (
        <View style={s.row}>{icon}<Text style={[s.buttonText, small && { fontSize: font.sm }, { color: txt }]}>{title}</Text></View>
      )}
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
  const { label, error, style, ...rest } = props;
  return (
    <View style={{ gap: space.xs }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={c.textMuted} accessibilityLabel={label ?? rest.placeholder} style={[s.input, error ? { borderColor: c.danger } : null, style]} {...rest} />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const s = useS();
  return children ? <Text style={s.error} accessibilityLiveRegion="polite">{children}</Text> : null;
}
export function Notice({ children }: { children: ReactNode }) {
  const c = useColors();
  return children ? <Text style={{ color: c.success }} accessibilityLiveRegion="polite">{children}</Text> : null;
}

export function Center({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg }}>{children}</View>;
}

export function Loading() {
  const c = useColors();
  return <Center><ActivityIndicator color={c.accent} /></Center>;
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  const s = useS();
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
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
  const box: ViewStyle = { width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: c.surfaceRaised,
    alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 2 : 0, borderColor: c.accent };
  return (
    <View style={box} accessibilityLabel={name ?? undefined}>
      {path ? <Image source={{ uri: imageUrl(path) }} style={{ width: size, height: size }} />
        : <Text style={{ color: c.text, fontWeight: '700', fontSize: size * 0.42 }}>{initials}</Text>}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill,
              backgroundColor: on ? c.accent : c.surface, borderWidth: 1, borderColor: on ? c.accent : c.border }}>
            <Text style={{ color: on ? c.onAccent : c.text, fontWeight: '600' }}>{o.label}</Text>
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
  title: { color: c.text, fontSize: font.xl, fontWeight: '700' },
  body: { color: c.text, fontSize: font.md, lineHeight: 22 },
  muted: { color: c.textMuted },
  label: { color: c.textMuted, fontSize: font.sm },
  button: { minHeight: 48, borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: font.md, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
    color: c.text, paddingHorizontal: space.md, fontSize: font.md },
  error: { color: c.danger, fontSize: font.sm },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: c.border },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: c.border },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingBottom: space.xl,
    maxWidth: 560, width: '100%', alignSelf: 'center' },
  sheetItem: { paddingVertical: space.md, paddingHorizontal: space.lg },
}));

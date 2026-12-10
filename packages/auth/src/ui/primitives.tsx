import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle } from 'react-native';
import { useAuthUi } from './context';

type Variant = 'body' | 'muted' | 'title' | 'heading' | 'label' | 'error' | 'info';

export function Txt({ children, variant = 'body', testID, selectable, style }: { children: ReactNode; variant?: Variant; testID?: string; selectable?: boolean; style?: TextStyle }) {
  const { colors, theme } = useAuthUi();
  const color = variant === 'muted' || variant === 'label' || variant === 'info' ? colors.muted : variant === 'error' ? colors.danger : colors.text;
  const size = variant === 'title' ? 22 : variant === 'heading' ? 18 : variant === 'label' ? 13 : 16;
  return (
    <Text testID={testID} selectable={selectable} accessibilityRole={variant === 'error' ? 'alert' : variant === 'title' ? 'header' : undefined}
      style={[{ color, fontSize: size, lineHeight: Math.round(size * 1.4), fontFamily: variant === 'title' ? theme.fonts.serif : theme.fonts.sans, fontWeight: variant === 'title' || variant === 'heading' ? '600' : variant === 'label' ? '600' : '400' }, style]}>
      {children}
    </Text>
  );
}

export function Btn({ label, onPress, variant = 'primary', disabled, loading, leading, testID }: {
  label: string; onPress(): void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'apple' | 'google' | 'dark';
  disabled?: boolean; loading?: boolean; leading?: ReactNode; testID?: string;
}) {
  const { colors, theme } = useAuthUi();
  const fill = variant === 'google' ? '#fff' : variant === 'apple' ? '#000' : variant === 'dark' ? '#111827' : variant === 'primary' ? colors.accent : variant === 'danger' ? colors.danger : variant === 'secondary' ? colors.surface : 'transparent';
  const fg = variant === 'google' ? '#303848' : variant === 'apple' || variant === 'dark' ? '#fff' : variant === 'primary' || variant === 'danger' ? colors.onAccent : variant === 'ghost' ? colors.accent : colors.text;
  const off = !!disabled || !!loading;
  const compactWeb = Platform.OS === 'web' && (variant === 'apple' || variant === 'dark');
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy: !!loading }} disabled={off} onPress={onPress}
      style={({ pressed }) => [styles.btn, { backgroundColor: fill, borderColor: variant === 'google' ? '#dadce0' : variant === 'secondary' ? colors.border : 'transparent', opacity: off ? 0.5 : pressed ? 0.8 : 1 }, (variant === 'ghost' || compactWeb) && styles.compact, leading ? styles.buttonWithIcon : undefined]}>
      {loading ? <ActivityIndicator color={fg} /> : <>
        {leading}
        <Text style={{ color: fg, fontSize: compactWeb ? 14 : 16, fontWeight: '600', fontFamily: theme.fonts.sans, textAlign: 'center' }}>{label}</Text>
      </>}
    </Pressable>
  );
}

export function Field({ label, testID, style, hideLabel, ...rest }: TextInputProps & { label: string; testID?: string; hideLabel?: boolean }) {
  const { colors, theme } = useAuthUi();
  return (
    <View style={styles.field}>
      {hideLabel ? null : <Txt variant="label">{label}</Txt>}
      <TextInput {...rest} testID={testID} accessibilityLabel={label} placeholderTextColor={colors.muted}
        style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.surface, fontFamily: theme.fonts.sans }, style]} />
    </View>
  );
}

export function Stack({ children, testID }: { children: ReactNode; testID?: string }) {
  return <View style={styles.stack} testID={testID}>{children}</View>;
}

export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  const { colors } = useAuthUi();
  return <View testID={testID} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>;
}

export function Row({ title, subtitle, onPress, testID }: { title: string; subtitle?: string | null; onPress?: () => void; testID?: string }) {
  const { colors } = useAuthUi();
  const body = <View style={styles.row}><Txt>{title}</Txt>{subtitle ? <Txt variant="muted">{subtitle}</Txt> : null}</View>;
  return onPress
    ? <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ borderBottomColor: colors.border, opacity: pressed ? 0.7 : 1 }, styles.rowWrap]}>{body}</Pressable>
    : <View testID={testID} style={[{ borderBottomColor: colors.border }, styles.rowWrap]}>{body}</View>;
}

/** The server's sentence, or nothing. */
export function ErrorLine({ error, testID }: { error: string | null; testID: string }) {
  return error ? <Txt variant="error" testID={testID}>{error}</Txt> : null;
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  field: { gap: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 17 },
  btn: { minHeight: 48, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonWithIcon: { flexDirection: 'row', gap: 10 },
  compact: { minHeight: 40 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  row: { gap: 2 },
  rowWrap: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});

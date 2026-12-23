/**
 * Tiny design system for the demo store — colors + a few reusable components so
 * every screen looks cohesive without pulling in a UI library.
 */
import React from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  type ViewStyle,
  type TextStyle,
} from 'react-native';

export const C = {
  bg: '#0f1115',
  surface: '#181b22',
  surface2: '#20242d',
  border: '#2a2f3a',
  text: '#f3f5f8',
  muted: '#9aa3b2',
  primary: '#5b8cff',
  primaryText: '#ffffff',
  success: '#37d29a',
  danger: '#ef6a5e',
  warn: '#f0b541',
};

export function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  disabled?: boolean;
}) {
  const palette: Record<string, { bg: string; fg: string; border: string }> = {
    primary: { bg: C.primary, fg: '#fff', border: C.primary },
    success: { bg: C.success, fg: '#06281e', border: C.success },
    danger: { bg: C.danger, fg: '#fff', border: C.danger },
    secondary: { bg: C.surface2, fg: C.text, border: C.border },
    ghost: { bg: 'transparent', fg: C.muted, border: C.border },
  };
  const p = palette[variant]!;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: p.bg,
          borderColor: p.border,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <Text style={[styles.btnText, { color: p.fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: TextStyle;
}) {
  return <Text style={[styles.section, style]}>{children}</Text>;
}

export function Pill({
  label,
  tone = 'muted',
}: {
  label: string;
  tone?: 'muted' | 'success' | 'danger' | 'primary';
}) {
  const colors = {
    muted: C.muted,
    success: C.success,
    danger: C.danger,
    primary: C.primary,
  };
  return (
    <View style={[styles.pill, { borderColor: colors[tone] }]}>
      <Text style={[styles.pillText, { color: colors[tone] }]}>{label}</Text>
    </View>
  );
}

export function Row({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[styles.row, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  btnText: { fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 16,
  },
  section: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: C.muted,
    marginBottom: 10,
  },
  pill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pillText: { fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});

import React from 'react';
import { TouchableOpacity, Text, StyleSheet, View } from 'react-native';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

/**
 * ActionCard - large bento-style action button.
 * Replaces boolean prop proliferation (isPrimary, isDark, etc.) with a
 * single `variant` string prop.
 *
 * Variants:
 *   'primary'  - brandForest background (green CTA)
 *   'dark'     - brandDark background (identity / delete)
 *   'light'    - surface background with subtle border (secondary action)
 *
 * @param {string}      variant       - 'primary' | 'dark' | 'light'
 * @param {string}      label         - Main button text
 * @param {string}      [sublabel]    - Optional smaller line below
 * @param {React.Node}  [icon]        - Optional icon slot (left of label)
 * @param {Function}    onPress
 * @param {object}      [style]       - Extra container overrides
 */
export default function ActionCard({ variant = 'light', label, sublabel, icon, onPress, style }) {
  const bg = VARIANT_BG[variant] ?? Colors.surface;
  const textColor = variant === 'light' ? Colors.onSurface : Colors.onPrimary;

  return (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: bg }, style]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`${label}${sublabel ? `, ${sublabel}` : ''}`}
      importantForAccessibility="yes"
    >

      {icon ? <View style={styles.iconSlot}>{icon}</View> : null}
      <Text style={[styles.label, { color: textColor }]}>{label}</Text>
      {sublabel ? (
        <Text style={[styles.sublabel, { color: textColor + 'AA' }]}>{sublabel}</Text>
      ) : null}
    </TouchableOpacity>
  );
}

const VARIANT_BG = {
  primary: Colors.brandForest,
  dark: Colors.brandDark,
  light: Colors.surface,
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    minHeight: 100,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
    flex: 1,
  },
  iconSlot: {
    marginBottom: Spacing.sm,
  },
  label: {
    fontSize: 18,
    fontFamily: FontFamily.bold,
    textAlign: 'center',
  },
  sublabel: {
    fontSize: 13,
    fontFamily: FontFamily.body,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
});

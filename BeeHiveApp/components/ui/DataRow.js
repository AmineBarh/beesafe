import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, FontFamily, Spacing } from '../../src/theme';

/**
 * DataRow - a single label/value pair inside a SectionCard.
 * Primitive component; no internal state.
 *
 * @param {string} label
 * @param {string|number} value
 */
export default function DataRow({ label, value }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label} numberOfLines={2}>{label}</Text>
      <Text style={styles.value} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 48,
    paddingVertical: Spacing.xs,
  },
  label: {
    flex: 1,
    fontSize: 15,
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    paddingRight: Spacing.sm,
  },
  value: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    textAlign: 'right',
    flexShrink: 0,
  },
});

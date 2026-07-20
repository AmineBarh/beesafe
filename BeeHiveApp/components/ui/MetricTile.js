import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

/**
 * MetricTile - displays a single sensor label and a big value.
 * Replaces the per-screen inline metric patterns.
 *
 * @param {string}        label       - e.g. "Température"
 * @param {string|number} value       - e.g. "34.2°C"
 * @param {string}        [accentColor] - Optional color for the value text
 * @param {React.Node}    [children]  - Optional chart/sparkline slot below the value
 */
export default function MetricTile({ label, value, accentColor, children }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, accentColor ? { color: accentColor } : null]}>
        {value ?? '--'}
      </Text>
      {children ? <View style={styles.chartSlot}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    flex: 1,
    minHeight: 100,
  },
  label: {
    fontSize: 13,
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    marginBottom: Spacing.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  value: {
    fontSize: 32,
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    lineHeight: 38,
  },
  chartSlot: {
    marginTop: Spacing.sm,
    flex: 1,
  },
});

import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

// ── Responsive scaling ──────────────────────────────────────────────────────
const { width: SW } = Dimensions.get('window');
const BASE = 1280;
const s = (v) => Math.round(v * Math.min(SW / BASE, 1));

/**
 * StatusPill - compact header badge showing colony age, temperature,
 * and weather condition.
 *
 * @param {string} age        - e.g. "2A · 3M · 5J"
 * @param {string} temp       - e.g. "18°C"
 * @param {string} condition  - e.g. "Ciel dégagé"
 */
export default function StatusPill({ age }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.age}>{age}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: s(14),
    paddingHorizontal: s(28),
    borderRadius: Radius.full,
    minHeight: s(52),
  },
  age: {
    color: '#ffffff',
    fontSize: s(24),
    fontFamily: FontFamily.bold,
    letterSpacing: 0.2,
  },
  sep: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: s(14),
  },
  temp: {
    color: '#ffffff',
    fontSize: s(16),
    fontFamily: FontFamily.bold,
  },
  condition: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: s(12),
    fontFamily: FontFamily.body,
  },
});

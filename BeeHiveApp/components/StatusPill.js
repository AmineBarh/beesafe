import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';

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
    backgroundColor: 'rgba(92, 92, 92, 0.55)',
    paddingVertical: s(10),
    paddingHorizontal: s(18),
    borderRadius: Radius.full,
    minHeight: s(40),
  },
  age: {
    color: Colors.surface,
    fontSize: s(14),
    fontFamily: FontFamily.bold,
  },
  sep: {
    color: 'rgba(255,255,255,0.4)',
    fontSize: s(14),
  },
  temp: {
    color: Colors.surface,
    fontSize: s(16),
    fontFamily: FontFamily.bold,
  },
  condition: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: s(12),
    fontFamily: FontFamily.body,
  },
});

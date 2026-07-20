import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';
import DataRow from './DataRow';

/**
 * SectionCard - white card with a title and a list of DataRow items.
 * Uses compound-component composition: accepts `rows` array OR custom `children`.
 *
 * @param {string}        title   - Section heading
 * @param {Array}         rows    - [{ label, value }] shorthand API
 * @param {React.Node}    children - Slot for custom content instead of rows
 */
export default function SectionCard({ title, rows, children }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {rows
        ? rows.map((row, i) => <DataRow key={i} label={row.label} value={String(row.value)} />)
        : children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    // No internal dividers - spacing only
  },
  title: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    marginBottom: Spacing.md,
  },
});

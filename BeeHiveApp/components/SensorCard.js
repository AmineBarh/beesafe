import React from 'react';
import { View, Text, StyleSheet, Dimensions, TouchableOpacity } from 'react-native';
import Sparkline from './Sparkline';
import MiniBarChart from './MiniBarChart';
import { useTimeSince } from '../hooks/useTimeSince';

const { width: SW } = Dimensions.get('window');
const BASE = 1280;
const s = (v) => Math.round(v * Math.min(SW / BASE, 1));

/**
 * Self-contained sensor data card with a sparkline and exact numeric value.
 *
 * @param {object}  props
 * @param {string}        props.value       - Display value (e.g. "27.2")
 * @param {string}        props.label       - Sensor label (e.g. "Température")
 * @param {string}        props.unit        - Unit suffix (e.g. "°C", "%", " kg")
 * @param {string}        props.color       - Sparkline stroke colour
 * @param {number[]}      [props.points=[]] - Data points for the sparkline
 * @param {number}        [props.lastUpdated] - Timestamp for the refresh badge
 * @param {object}        [props.style]     - Extra container styles
 * @param {'line'|'bar'}  [props.chartType='line']
 * @param {Function}      [props.onPress]   - Opens history modal
 */
function SensorCard({ value, label, unit = '', color, points = [], lastUpdated, style, chartType = 'line', onPress }) {
  const timeSince = useTimeSince(lastUpdated);

  // Strip any unit already baked into value so we can show them separately
  const rawNum = typeof value === 'string'
    ? value.replace(/[°C%kg dBm]/gi, '').trim()
    : value;

  const content = (
    <View style={[styles.card, style]}>
      {/* Top row: label + time badge */}
      <View style={styles.topRow}>
        <Text style={styles.cardLabel}>{label}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{timeSince || '–'}</Text>
        </View>
      </View>

      {/* Big numeric value */}
      <View style={styles.valueRow}>
        <Text style={[styles.numericValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
          {rawNum ?? '--'}
        </Text>
        {unit ? <Text style={styles.unitText}>{unit}</Text> : null}
      </View>

      {/* Tap hint */}
      {onPress && (
        <Text style={styles.tapHint}>Voir historique →</Text>
      )}

      {/* History chart fills remaining space */}
      <View style={styles.chartWrapper}>
        {chartType === 'bar' ? (
          <MiniBarChart
            points={points}
            color={color}
            type={label.toLowerCase().includes('rssi') ? 'rssi' : 'snr'}
          />
        ) : (
          <Sparkline points={points} color={color} />
        )}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.82} style={{ flex: 1 }}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

const CARD_PAD = s(14);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: s(18),
    padding: CARD_PAD,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(4),
  },
  cardLabel: {
    fontSize: s(11),
    fontFamily: 'DMSans_700Bold',
    color: '#888',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  badge: {
    backgroundColor: '#F5F5F5',
    paddingVertical: 3,
    paddingHorizontal: s(8),
    borderRadius: 10,
  },
  badgeText: {
    fontSize: s(9),
    fontFamily: 'DMSans_700Bold',
    color: '#999',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: s(3),
    marginBottom: s(2),
  },
  numericValue: {
    fontSize: s(32),
    fontFamily: 'DMSans_700Bold',
    lineHeight: s(36),
  },
  unitText: {
    fontSize: s(14),
    fontFamily: 'DMSans_700Bold',
    color: '#999',
    marginBottom: s(4),
  },
  tapHint: {
    fontSize: s(9),
    fontFamily: 'DMSans_700Bold',
    color: '#ccc',
    marginBottom: s(4),
    letterSpacing: 0.3,
  },
  chartWrapper: {
    flex: 1,
    marginHorizontal: -CARD_PAD,
    marginBottom: -CARD_PAD,
    overflow: 'hidden',
  },
});

// Memoized: dashboard streams update ~every 750ms; skip re-render when props are unchanged.
export default React.memo(SensorCard);

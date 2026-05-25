import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import Sparkline from './Sparkline';
import MiniBarChart from './MiniBarChart';
import { useTimeSince } from '../hooks/useTimeSince';

const { width: SW } = Dimensions.get('window');
const BASE = 1280;
const s = (v) => Math.round(v * Math.min(SW / BASE, 1));

/**
 * Self-contained sensor data card with a sparkline.
 *
 * @param {object} props
 * @param {string}        props.value  - Display value (e.g. "27.2°C")
 * @param {string}        props.label  - Sensor label (e.g. "Temperature")
 * @param {string}        props.color  - Sparkline stroke colour
 * @param {number[]}      [props.points=[]] - Optional data points for the sparkline
 * @param {number}        [props.lastUpdated] - Timestamp for the refresh badge
 * @param {object}        [props.style] - Extra container styles
 * @param {'line' | 'bar'} [props.chartType='line'] - Visual style of the history chart
 */
export default function SensorCard({ value, label, color, points = [], lastUpdated, style, chartType = 'line' }) {
  const timeSince = useTimeSince(lastUpdated);

  return (
    <View style={[styles.card, style]}>
      {/* Top section: title + badge */}
      <View style={styles.topRow}>
        <View>
          <Text style={styles.cardTitleLarge}>{value}</Text>
          <Text style={styles.cardSubtitleSmallBold}>{label}</Text>
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{timeSince}</Text>
        </View>
      </View>

      {/* History chart fills ALL remaining space */}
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
}

const CARD_PAD = s(14);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: s(18),
    padding: CARD_PAD,
    overflow: 'hidden',
    // shadows removed for clean bento look
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardTitleLarge: {
    fontSize: s(26),
    fontFamily: 'DMSans_700Bold',
    color: '#1a1a1a',
    lineHeight: s(30),
  },
  cardSubtitleSmallBold: {
    fontSize: s(11),
    fontFamily: 'DMSans_700Bold',
    color: '#666',
    marginTop: 2,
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
  chartWrapper: {
    flex: 1,              // takes all remaining vertical space
    marginTop: s(6),
    marginHorizontal: -CARD_PAD, // bleed to card edges (cancel card padding)
    marginBottom: -CARD_PAD,     // bleed to card bottom edge
    overflow: 'hidden',
  },
});

import React from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import SensorCard from './SensorCard';
import QueenCard from './QueenCard';
import { useTimeSince } from '../hooks/useTimeSince';
import { Colors } from '../src/theme';

const { width: SCREEN_W, height: SCREEN_HEIGHT } = Dimensions.get('window');
const BASE_W = 1280;
const s = (v) => Math.round(v * Math.min(SCREEN_W / BASE_W, 1));

// Available height ≈ screen height - header (~80px) - top padding (~20px) - bottom padding (~20px) - 2 gaps between rows (~10px each)
const CARD_HEIGHT = (SCREEN_HEIGHT - 80 - 20 - 20 - 20) / 3;

// ---------------------------------------------------------------------------
// Prediction helpers
// ---------------------------------------------------------------------------
const getPredictionBarColor = (status) => {
  if (!status) return null;
  const st = status.toLowerCase();
  if (st === 'active' || st === 'normal') return null;
  if (st.includes('pre swarm') || st.includes('pre-swarm') || st.includes('pré-essaimage')) return '#FF9800';
  if (st.includes('missing queen') || st.includes('reine manquante')) return '#F44336';
  if (st.includes('queen hatching') || st.includes('naissance de reine')) return '#FFC107';
  if (st.includes('swarm') || st.includes('essaimage')) return '#B71C1C';
  return null;
};

// Text color for the status label
const PREDICTION_TEXT_COLORS = {
  'Active': Colors.primary,
  'Normal': Colors.primary,
  'Pre Swarm': '#FF9800',
  'Pre-Swarm': '#FF9800',
  'Pré-essaimage': '#FF9800',
  'Missing Queen': '#F44336',
  'Reine manquante': '#F44336',
  'Queen Hatching': '#FFC107',
  'Naissance de reine': '#FFC107',
  'Swarm': '#B71C1C',
  'Essaimage': '#B71C1C',
};

/**
 * Bento grid layout for the Vue Globale dashboard.
 *
 * @param {object} props
 * @param {object}  props.hive            - Hive metadata
 * @param {object}  props.queen           - Queen info
 * @param {object}  props.sensors         - Sensor readings
 * @param {number}  [props.lastUpdated]    - Timestamp of latest data
 * @param {string}  [props.prediction='Active'] - Prediction status label
 */
const BentoGrid = ({ hive, queen, sensors, lastUpdated, prediction = 'Active' }) => {
  const predictionColor = PREDICTION_TEXT_COLORS[prediction] || '#1a1a1a';
  const barColor = getPredictionBarColor(prediction);
  const timeSince = useTimeSince(lastUpdated);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={styles.bentoGrid}>

        {/* ── Row 1 - Hive info (wide) + Queen info ── */}
        <View style={styles.row}>
          <View style={[styles.card, styles.cardWide, styles.darkCard]}>
            <Text style={styles.hiveTitle}>{hive.name}</Text>
            <Text style={styles.hiveSubtitle}>{hive.location}</Text>

            <View style={styles.hiveInfoList}>
              <View style={styles.hiveInfoRow}>
                <Text style={styles.infoLabel}>Date de création</Text>
                <Text style={styles.infoValue}>{hive.createdAt}</Text>
              </View>
              <View style={styles.hiveInfoRow}>
                <Text style={styles.infoLabel}>Type de Ruche</Text>
                <Text style={styles.infoValue}>{hive.type}</Text>
              </View>
              <View style={styles.hiveInfoRow}>
                <Text style={styles.infoLabel}>Type d'essaim</Text>
                <Text style={styles.infoValue}>{hive.swarmType}</Text>
              </View>
            </View>
          </View>

          <QueenCard
            breed={queen.breed}
            date={queen.date}
            marquageColor={queen.marquageColor}
            prediction={prediction}
            style={styles.card}
          />
        </View>

        {/* ── Row 2 - Temperature + Humidity + Prediction ── */}
        <View style={styles.row}>
          <SensorCard
            value={sensors.temperature?.current}
            label="Température"
            color="#FF9800"
            points={sensors.temperature?.history}
            lastUpdated={lastUpdated}
            style={styles.card}
          />
          <SensorCard
            value={sensors.humidity?.current}
            label="Humidité"
            color="#2196F3"
            points={sensors.humidity?.history}
            lastUpdated={lastUpdated}
            style={styles.card}
          />

          <View style={[styles.card, styles.cardUnit]}>
            <View style={styles.predictionHeader}>
              <Text style={styles.predictionTitle}>Prediction</Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{timeSince}</Text>
              </View>
            </View>

            <View style={styles.centerContent}>
              <Text style={[styles.predictionStatus, { color: predictionColor }]}>
                {sensors.prediction?.current || 'Active'}
              </Text>
            </View>

            <View style={styles.predictionBarTrack}>
              {barColor && (
                <View style={[styles.predictionBarFill, { backgroundColor: barColor }]} />
              )}
            </View>
          </View>
        </View>

        {/* ── Row 3 - Weight + RSSI + SNR ── */}
        <View style={styles.row}>
          <SensorCard
            value={sensors.weight?.current}
            label="Poids"
            color={Colors.primary}
            points={sensors.weight?.history}
            lastUpdated={lastUpdated}
            style={styles.card}
          />
          <SensorCard
            value={sensors.rssi?.current}
            label="RSSI"
            color="#9E9E9E"
            points={sensors.rssi?.history}
            lastUpdated={lastUpdated}
            style={styles.card}
            chartType="bar"
          />
          <SensorCard
            value={sensors.snr?.current}
            label="SNR"
            color="#9E9E9E"
            points={sensors.snr?.history}
            lastUpdated={lastUpdated}
            style={styles.card}
            chartType="bar"
          />
        </View>

      </View>
    </ScrollView>
  );
};

// ---------------------------------------------------------------------------
// Styles - no shadows on bento cards, responsive text
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  scrollContent: {
    gap: s(10),
    paddingBottom: 20,
  },
  bentoGrid: {
  },
  row: {
    flexDirection: 'row',
    gap: s(10),
    height: CARD_HEIGHT,
    marginBottom: s(10),
  },

  /* ── Shared card shell — NO shadow / elevation ── */
  card: {
    backgroundColor: '#fff',
    borderRadius: s(18),
    padding: s(16),
    height: CARD_HEIGHT,
    overflow: 'hidden',
    // shadows removed for clean bento look
  },
  cardUnit: {
    flex: 1,
  },
  cardWide: {
    flex: 2,
  },

  /* ── Dark Hive Card ── */
  darkCard: {
    backgroundColor: 'rgba(51, 51, 51, 1)',
  },
  hiveTitle: {
    fontSize: s(26),
    fontFamily: 'DMSans_700Bold',
    color: Colors.primary,
    lineHeight: s(30),
  },
  hiveSubtitle: {
    fontSize: s(16),
    fontFamily: 'DMSans_400Regular',
    color: '#fff',
    marginBottom: s(12),
  },
  hiveInfoList: {
    flex: 1,
    justifyContent: 'center',
  },
  hiveInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(5),
  },
  infoLabel: {
    fontFamily: 'DMSans_400Regular',
    color: '#aaa',
    fontSize: s(13),
  },
  infoValue: {
    fontFamily: 'DMSans_700Bold',
    color: '#fff',
    fontSize: s(13),
    textAlign: 'right',
  },

  /* ── Prediction Card ── */
  predictionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  predictionTitle: {
    fontSize: s(24),
    fontFamily: 'DMSans_700Bold',
    color: '#1a1a1a',
  },
  badge: {
    backgroundColor: '#F5F5F5',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: s(10),
    fontFamily: 'DMSans_700Bold',
    color: '#999',
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  predictionStatus: {
    fontSize: s(18),
    fontFamily: 'DMSans_700Bold',
    textAlign: 'center',
  },
  predictionBarTrack: {
    height: s(8),
    backgroundColor: '#E0E0E0', // always grey base
    borderRadius: 5,
    marginTop: 'auto',
    marginBottom: 4,
    overflow: 'hidden',
  },
  predictionBarFill: {
    height: '100%',
    width: '100%',
    borderRadius: 5,
  },
});

export default BentoGrid;


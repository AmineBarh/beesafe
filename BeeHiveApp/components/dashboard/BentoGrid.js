import React, { useState } from 'react';
import { View, Text, StyleSheet, Dimensions, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import SensorCard from '../SensorCard';
import QueenCard from './QueenCard';
import SensorHistoryModal from './SensorHistoryModal';
import { useTimeSince } from '../../hooks/useTimeSince';
import { Colors } from '../../src/theme';

const { width: SCREEN_W, height: SCREEN_HEIGHT } = Dimensions.get('window');
const BASE_W = 1280;
const s = (v) => Math.round(v * Math.min(SCREEN_W / BASE_W, 1));

// Available height ≈ screen height - header (~80px) - top/bottom padding (~40px) - row gaps (~20px)
const CARD_HEIGHT = (SCREEN_HEIGHT - 80 - 40 - 20) / 3;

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

// Sensor definitions: which key to read, display label, colour, unit
const SENSOR_DEFS = [
  { key: 'temperature', label: 'Température', color: '#FF9800', unit: '°C', chartType: 'line' },
  { key: 'humidity', label: 'Humidité', color: '#2196F3', unit: '%', chartType: 'line' },
  { key: 'weight', label: 'Poids', color: Colors.primary, unit: ' kg', chartType: 'line' },
  { key: 'rssi', label: 'RSSI', color: '#9E9E9E', unit: ' dBm', chartType: 'bar' },
  { key: 'snr', label: 'SNR', color: '#9E9E9E', unit: ' dB', chartType: 'bar' },
  { key: 'prediction', label: 'Prédiction', color: '#9C27B0', unit: '', chartType: 'line' },
];

/**
 * Bento grid layout for the Vue Globale dashboard.
 *
 * @param {object}  props.hive          - Hive metadata
 * @param {object}  props.queen         - Queen info
 * @param {object}  props.sensors       - Live sensor readings from context
 * @param {string}  props.nodeId        - Node ID used to fetch history
 * @param {number}  [props.lastUpdated] - Timestamp of latest data
 * @param {string}  [props.prediction]  - Prediction status label
 */
const BentoGrid = ({ hive, queen, sensors, nodeId, lastUpdated, prediction = 'Active', onEditHive, onEditQueen }) => {
  const predictionColor = PREDICTION_TEXT_COLORS[prediction] || '#1a1a1a';
  const barColor = getPredictionBarColor(prediction);
  const timeSince = useTimeSince(lastUpdated);

  // Modal state
  const [modalSensor, setModalSensor] = useState(null); // one of SENSOR_DEFS or null

  const openModal = (sensorDef) => setModalSensor(sensorDef);
  const closeModal = () => setModalSensor(null);

  return (
    <>
      <View style={styles.bentoGrid}>

        {/* ── Row 1 - Hive info (wide) + Queen info ── */}
        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.card, styles.cardWide, styles.darkCard]}
            activeOpacity={0.8}
            onPress={onEditHive}
            disabled={!onEditHive}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.hiveTitle}>{hive.name}</Text>
                <Text style={styles.hiveSubtitle}>{hive.location}</Text>
              </View>
            </View>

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
          </TouchableOpacity>

          <QueenCard
            breed={queen.breed}
            date={queen.date}
            marquageColor={queen.marquageColor}
            prediction={prediction}
            style={styles.card}
            onEdit={onEditQueen}
          />
        </View>

        {/* ── Row 2 - Temperature + Humidity + Prediction ── */}
        <View style={styles.row}>
          {['temperature', 'humidity'].map(key => {
            const def = SENSOR_DEFS.find(d => d.key === key);
            return (
              <SensorCard
                key={key}
                value={sensors[key]?.current}
                label={def.label}
                unit={def.unit}
                color={def.color}
                points={sensors[key]?.history}
                lastUpdated={lastUpdated}
                style={styles.card}
                chartType={def.chartType}
                onPress={() => openModal(def)}
              />
            );
          })}

          <TouchableOpacity
            style={[styles.card, styles.cardUnit]}
            activeOpacity={0.8}
            onPress={() => {
              const def = SENSOR_DEFS.find(d => d.key === 'prediction');
              if (def) openModal(def);
            }}
          >
            <View style={styles.predictionHeader}>
              <Text style={styles.predictionTitle}>Prédiction</Text>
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
          </TouchableOpacity>
        </View>

        {/* ── Row 3 - Weight + RSSI + SNR ── */}
        <View style={styles.row}>
          {['weight', 'rssi', 'snr'].map(key => {
            const def = SENSOR_DEFS.find(d => d.key === key);
            return (
              <SensorCard
                key={key}
                value={sensors[key]?.current}
                label={def.label}
                unit={def.unit}
                color={def.color}
                points={sensors[key]?.history}
                lastUpdated={lastUpdated}
                style={styles.card}
                chartType={def.chartType}
                onPress={() => openModal(def)}
              />
            );
          })}
        </View>

      </View>

      {/* ── History Modal ── */}
      <SensorHistoryModal
        visible={!!modalSensor}
        nodeId={nodeId}
        sensorKey={modalSensor?.key}
        label={modalSensor?.label}
        color={modalSensor?.color}
        unit={modalSensor?.unit}
        onClose={closeModal}
      />
    </>
  );
};

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  bentoGrid: {},
  row: {
    flexDirection: 'row',
    gap: s(10),
    height: CARD_HEIGHT,
    marginBottom: s(10),
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: s(18),
    padding: s(16),
    height: CARD_HEIGHT,
    overflow: 'hidden',
    flex: 1,
  },
  cardUnit: { flex: 1 },
  cardWide: { flex: 2 },

  /* Dark Hive Card */
  darkCard: { backgroundColor: 'rgba(51, 51, 51, 1)' },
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
  hiveInfoList: { flex: 1, justifyContent: 'center' },
  hiveInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(5),
  },
  infoLabel: { fontFamily: 'DMSans_400Regular', color: '#aaa', fontSize: s(13) },
  infoValue: { fontFamily: 'DMSans_700Bold', color: '#fff', fontSize: s(13), textAlign: 'right' },

  /* Prediction Card */
  predictionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  predictionTitle: { fontSize: s(24), fontFamily: 'DMSans_700Bold', color: '#1a1a1a' },
  badge: { backgroundColor: '#F5F5F5', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
  badgeText: { fontSize: s(10), fontFamily: 'DMSans_700Bold', color: '#999' },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  predictionStatus: { fontSize: s(18), fontFamily: 'DMSans_700Bold', textAlign: 'center' },
  predictionBarTrack: {
    height: s(8),
    backgroundColor: '#E0E0E0',
    borderRadius: 5,
    marginTop: 'auto',
    marginBottom: 4,
    overflow: 'hidden',
  },
  predictionBarFill: { height: '100%', width: '100%', borderRadius: 5 },
  editHiveBtn: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(4),
  },
});

// Memoized: the hive dashboard re-renders on every ~750ms stream tick;
// skip BentoGrid work unless its props actually change.
export default React.memo(BentoGrid);

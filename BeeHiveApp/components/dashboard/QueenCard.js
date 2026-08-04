import React from 'react';
import { View, Text, Image, StyleSheet, Dimensions, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors } from '../../src/theme';

const { width: SW } = Dimensions.get('window');
const BASE = 1280;
const s = (v) => Math.round(v * Math.min(SW / BASE, 1));

// Bee image size scales with screen width — smaller on tablets
const BEE_SIZE = s(75);
const MARQUAGE_SIZE = s(19);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const getMarquageColor = (birthDateStr) => {
  if (!birthDateStr || birthDateStr === '--') return '#FFFFFF';
  // Attempt to extract the year (e.g., from '10-05-2024' or just '2024')
  const parts = birthDateStr.toString().split('-');
  const yearStr = parts.length > 2 ? parts[2] : parts[0];
  const year = parseInt(yearStr);
  const digit = year % 5;

  switch (digit) {
    case 1: return '#FFFFFF'; // white  - years ending in 1 or 6
    case 2: return '#FFFF00'; // yellow - years ending in 2 or 7
    case 3: return '#FF0000'; // red    - years ending in 3 or 8
    case 4: return '#4CAF50'; // green  - years ending in 4 or 9
    case 0: return '#2196F3'; // blue   - years ending in 5 or 0
    default: return '#FFFFFF';
  }
};

// Premium HSL-tailored color palettes for each of the 5 hive states
const STATE_COLORS = {
  'Active': { bg: 'rgba(0,255,136,0.1)', text: Colors.brandForest, border: Colors.primary + '44' },
  'Normal': { bg: 'rgba(0,255,136,0.1)', text: Colors.brandForest, border: Colors.primary + '44' },
  'Missing Queen': { bg: Colors.errorContainer, text: Colors.error, border: Colors.error + '44' },
  'Reine manquante': { bg: Colors.errorContainer, text: Colors.error, border: Colors.error + '44' },
  'Queen Hatching': { bg: Colors.surfaceContainerLow, text: Colors.secondary, border: Colors.secondary + '44' },
  'Naissance de reine': { bg: Colors.surfaceContainerLow, text: Colors.secondary, border: Colors.secondary + '44' },
  'Pre Swarm': { bg: 'rgba(255,145,0,0.1)', text: Colors.secondary, border: Colors.secondary + '44' },
  'Pre-Swarm': { bg: 'rgba(255,145,0,0.1)', text: Colors.secondary, border: Colors.secondary + '44' },
  'Pré-essaimage': { bg: 'rgba(255,145,0,0.1)', text: Colors.secondary, border: Colors.secondary + '44' },
  'Swarm': { bg: Colors.errorContainer, text: Colors.error, border: Colors.error + '44' },
  'Essaimage': { bg: Colors.errorContainer, text: Colors.error, border: Colors.error + '44' },
};

/**
 * Redesigned Queen information card with a premium layout and background illustration.
 *
 * @param {object} props
 * @param {string} props.breed          - Bee breed name
 * @param {string} props.date           - Birth date string (e.g. "10-05-2024")
 * @param {string} [props.prediction]   - Current prediction status label
 * @param {object} [props.style]        - Extra container styles
 */
export default function QueenCard({ breed, date, prediction = 'Active', style, onEdit }) {
  const birthDate = date || '--';
  const markingColor = getMarquageColor(birthDate);

  // Normalize display string to clean English states
  let displayPrediction = prediction;
  if (prediction === 'Normal') displayPrediction = 'Active';
  else if (prediction === 'Reine manquante') displayPrediction = 'Missing Queen';
  else if (prediction === 'Naissance de reine') displayPrediction = 'Queen Hatching';
  else if (prediction === 'Pré-essaimage') displayPrediction = 'Pre Swarm';
  else if (prediction === 'Essaimage') displayPrediction = 'Swarm';

  const badgeTheme = STATE_COLORS[prediction] || STATE_COLORS['Active'];

  return (
    <TouchableOpacity
      style={[styles.card, style]}
      activeOpacity={0.8}
      onPress={onEdit}
      disabled={!onEdit}
    >
      {/* Title + Status Badge row */}
      <View style={styles.headerRow}>
        <Text style={styles.title}>Info sur Reine</Text>
        <View style={[styles.stateBadge, { backgroundColor: badgeTheme.bg, borderColor: badgeTheme.border }]}>
          <Text style={[styles.stateBadgeText, { color: badgeTheme.text }]}>
            {displayPrediction}
          </Text>
        </View>
      </View>

      {/* Info rows */}
      <View style={styles.row}>
        <Text style={styles.label}>Année de naissance</Text>
        <Text style={styles.value}>{birthDate}</Text>
      </View>

      <View style={styles.row}>
        <Text style={styles.label}>Race</Text>
        <Text style={styles.value}>{breed || 'Buckfast'}</Text>
      </View>

      <View style={styles.row}>
        <Text style={styles.label}>Marquage</Text>
      </View>

      {/* Bee image with marquage circle underneath */}
      <View style={[styles.beeContainer, { pointerEvents: 'none' }]}>
        {/* Colored circle - behind the bee, visible through the hole */}
        <View style={[styles.marquageCircle, { backgroundColor: markingColor }]} />
        {/* Bee image on top */}
        <Image
          source={require('../../assets/bee3d.png')}
          style={styles.beeImage}
          resizeMode="contain"
        />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: s(18),
    padding: s(14),
    overflow: 'hidden',
    // shadows removed for clean bento look
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(10),
  },
  title: {
    fontSize: s(16),
    fontFamily: 'DMSans_700Bold',
    color: Colors.onSurface,
  },
  stateBadge: {
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(8),
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateBadgeText: {
    fontSize: s(8.5),
    fontFamily: 'DMSans_700Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(6),
  },
  label: {
    fontSize: s(11),
    fontFamily: 'DMSans_400Regular',
    color: Colors.onSurfaceVariant,
  },
  value: {
    fontSize: s(11),
    fontFamily: 'DMSans_700Bold',
    color: Colors.onSurface,
  },
  beeContainer: {
    position: 'absolute',
    bottom: s(-16),
    right: '-5%',
    width: BEE_SIZE,
    height: BEE_SIZE,
    transform: [{ rotate: '-45deg' }],
  },
  marquageCircle: {
    position: 'absolute',
    width: MARQUAGE_SIZE,
    height: MARQUAGE_SIZE,
    borderRadius: MARQUAGE_SIZE / 2,
    // Align with the transparent hole on the bee thorax (scaled)
    top: BEE_SIZE * 0.22,
    left: BEE_SIZE * 0.37,
    zIndex: 0,
  },
  beeImage: {
    position: 'absolute',
    width: BEE_SIZE,
    height: BEE_SIZE,
    zIndex: 1,
    opacity: 0.9,
  },
  editBtn: {
    marginLeft: s(4),
    justifyContent: 'center',
    alignItems: 'center',
  },
});

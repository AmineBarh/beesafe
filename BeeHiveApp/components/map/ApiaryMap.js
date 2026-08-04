import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { s } from '../../src/utils/scaling';
import { Colors } from '../../src/theme';

/**
 * Web Fallback for ApiaryMap.
 * @maplibre/maplibre-react-native does not support the Web platform.
 * The native implementation uses MapLibre GL with OpenStreetMap data.
 */
export default function ApiaryMap({ apiaries = [], hives = [], onSelectApiary, selectedId }) {
  const allMarkers = useMemo(() => {
    const markers = [];
    apiaries.forEach(a => {
      const coords = a.localisation || a.coordinates;
      if (coords?.lat) markers.push({ type: 'apiary', name: a.nom });
    });
    hives.forEach(h => {
      const coords = h.localisation || h.coordinates;
      if (coords?.lat) markers.push({ type: 'hive', name: h.nom });
    });
    return markers;
  }, [apiaries, hives]);

  return (
    <View style={styles.container}>
      <View style={styles.placeholder}>
        <Feather name="map" size={s(48)} color={Colors.primary} />
        <Text style={styles.title}>Carte (Indisponible sur Web)</Text>
        <Text style={styles.subtitle}>
          L'aperçu cartographique est optimisé pour les tablettes Android et iOS.
        </Text>
        
        {allMarkers.length > 0 && (
          <View style={styles.stats}>
            <Text style={styles.statText}>{allMarkers.filter(m => m.type === 'apiary').length} ruchers</Text>
            <Text style={styles.statText}>{allMarkers.filter(m => m.type === 'hive').length} ruches</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#1a1a2e',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(24),
    gap: s(12),
  },
  title: {
    fontSize: s(18),
    fontWeight: 'bold',
    color: '#ffffff',
    marginTop: s(8),
  },
  subtitle: {
    fontSize: s(14),
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    maxWidth: '80%',
  },
  stats: {
    flexDirection: 'row',
    gap: s(16),
    marginTop: s(20),
    padding: s(12),
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
  },
  statText: {
    color: Colors.primary,
    fontWeight: '600',
    fontSize: s(14),
  }
});
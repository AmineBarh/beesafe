import React, { useRef, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Feather } from '@expo/vector-icons';
// MapLibre v11 exposes named exports only — there is no default export and no
// setAccessToken() (that was a Mapbox-fork leftover removed in v10). Importing a
// default here yields `undefined` and crashes the app at module load.
import { Map as MapLibreMap, Camera, Marker } from '@maplibre/maplibre-react-native';
import { s } from '../../src/utils/scaling';

const MAP_STYLE_URL = process.env.EXPO_PUBLIC_MAP_STYLE_URL
  || 'https://demotiles.maplibre.org/style.json'; // fallback for dev only

// Default center: France
const DEFAULT_CENTER = [2.3522, 46.8534]; // [longitude, latitude]
const DEFAULT_ZOOM = 5;

export default function ApiaryMap({ apiaries = [], hives = [], onSelectApiary, selectedId }) {
  const cameraRef = useRef(null);

  // ── Process Markers ────────────────────────────────────────────────────────
  const processedMarkers = useMemo(() => {
    const markers = [];

    apiaries.forEach((apiary) => {
      const apiaryCoords = apiary.localisation || apiary.coordinates;
      if (apiaryCoords?.lat && apiaryCoords?.lng) {
        markers.push({
          id: `apiary-${apiary._id}`,
          coordinate: [apiaryCoords.lng, apiaryCoords.lat], // MapLibre: [lng, lat]
          title: apiary.nom,
          snippet: 'Site Apicole (Rucher)',
          data: apiary,
          type: 'apiary',
        });
      }

      if (Array.isArray(apiary.ruches)) {
        apiary.ruches.forEach((h) => {
          const hCoords = h.localisation || h.coordinates;
          if (hCoords?.lat && hCoords?.lng) {
            markers.push({
              id: `hive-${h._id}`,
              coordinate: [hCoords.lng, hCoords.lat],
              title: h.nom,
              snippet: `Ruche dans ${apiary.nom}`,
              parentApiaryId: apiary._id,
              type: 'hive',
            });
          }
        });
      }
    });

    return markers;
  }, [apiaries, hives]);

  // ── Fit all markers ────────────────────────────────────────────────────────
  const fitAllMarkers = useCallback(() => {
    if (processedMarkers.length === 0 || !cameraRef.current) return;

    if (processedMarkers.length === 1) {
      cameraRef.current.flyTo({
        center: processedMarkers[0].coordinate,
        zoom: 14,
        duration: 700,
      });
      return;
    }

    const lngs = processedMarkers.map((m) => m.coordinate[0]);
    const lats = processedMarkers.map((m) => m.coordinate[1]);

    // v11 fitBounds takes a single [sw, ne] bounds tuple + an options object.
    cameraRef.current.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)], // sw
        [Math.max(...lngs), Math.max(...lats)], // ne
      ],
      { padding: 60, duration: 700 }
    );
  }, [processedMarkers]);

  useEffect(() => {
    const timer = setTimeout(fitAllMarkers, 1000);
    return () => clearTimeout(timer);
  }, [fitAllMarkers]);

  // ── Marker tap handler ─────────────────────────────────────────────────────
  const handleMarkerPress = useCallback(
    (marker) => {
      if (marker.type === 'apiary') {
        onSelectApiary?.(marker.data);
      } else if (marker.parentApiaryId) {
        const parent = apiaries.find((a) => a._id === marker.parentApiaryId);
        if (parent) onSelectApiary?.(parent);
      }
    },
    [apiaries, onSelectApiary]
  );

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <MapLibreMap
        style={styles.map}
        mapStyle={MAP_STYLE_URL}
        logo={false}
        attribution={false}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center:
              processedMarkers.length > 0
                ? processedMarkers[0].coordinate
                : DEFAULT_CENTER,
            zoom: DEFAULT_ZOOM,
          }}
        />

        {processedMarkers.map((marker) => (
          <Marker
            key={marker.id}
            id={marker.id}
            lngLat={marker.coordinate}
            onPress={() => handleMarkerPress(marker)}
          >
            <View
              style={[
                styles.markerOuter,
                marker.type === 'hive' && styles.markerHive,
                selectedId && marker.data?._id === selectedId && styles.markerSelected,
              ]}
            >
              <View style={styles.markerInner}>
                <Text style={styles.markerIcon}>
                  {marker.type === 'apiary' ? '🐝' : '🍯'}
                </Text>
              </View>
            </View>
          </Marker>
        ))}
      </MapLibreMap>

      {/* ── Recenter button ──────────────────────────────────────────────── */}
      <TouchableOpacity
        style={[styles.recenterBtn, { width: s(44), height: s(44), borderRadius: s(12) }]}
        onPress={fitAllMarkers}
      >
        <Feather name="maximize-2" size={s(18)} color="#ffffff" />
      </TouchableOpacity>

      {/* ── OSM Attribution (required) ───────────────────────────────────── */}
      <TouchableOpacity
        style={styles.attribution}
        onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')}
        activeOpacity={0.7}
      >
        <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#1a1a2e',
  },
  map: {
    flex: 1,
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Marker styles ───────────────────────────────────────────────────────
  markerOuter: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 179, 0, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFB300',
  },
  markerHive: {
    backgroundColor: 'rgba(139, 195, 74, 0.25)',
    borderColor: '#8BC34A',
  },
  markerSelected: {
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  markerInner: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  markerIcon: {
    fontSize: 14,
  },
  // ── Attribution ─────────────────────────────────────────────────────────
  attribution: {
    position: 'absolute',
    bottom: 4,
    left: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  attributionText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
  },
});
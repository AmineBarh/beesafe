import React, { useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { GoogleMaps, AppleMaps } from 'expo-maps';
import { s } from '../src/utils/scaling';

// Load assets
const BEE_GOLD = require('../assets/bee_gold.png');
const BEE_GREEN = require('../assets/bee_green.png');

const MapView = Platform.OS === 'ios' ? AppleMaps.View : GoogleMaps.View;

export default function ApiaryMap({ apiaries = [], hives = [], onSelectApiary, selectedId }) {
  const mapRef = useRef(null);

  // ── Process Markers ────────────────────────────────────────────────────────
  const processedMarkers = useMemo(() => {
    const markers = [];

    apiaries.forEach((apiary) => {
      const apiaryCoords = apiary.localisation || apiary.coordinates;
      if (apiaryCoords?.lat && apiaryCoords?.lng) {
        markers.push({
          id: `apiary-${apiary._id}`,
          coordinates: { latitude: apiaryCoords.lat, longitude: apiaryCoords.lng },
          title: apiary.nom,
          snippet: 'Site Apicole (Rucher)',
          icon: BEE_GOLD, // Use the custom icon
          data: apiary,
          type: 'apiary'
        });
      }
      
      if (Array.isArray(apiary.ruches)) {
        apiary.ruches.forEach((h) => {
          const hCoords = h.localisation || h.coordinates;
          if (hCoords?.lat && hCoords?.lng) {
            markers.push({
              id: `hive-${h._id}`,
              coordinates: { latitude: hCoords.lat, longitude: hCoords.lng },
              title: h.nom,
              snippet: `Ruche dans ${apiary.nom}`,
              icon: BEE_GREEN, // Use the green icon for hives
              parentApiaryId: apiary._id,
              type: 'hive'
            });
          }
        });
      }
    });

    return markers;
  }, [apiaries, hives]);

  const fitAllMarkers = () => {
    if (processedMarkers.length === 0 || !mapRef.current) return;

    const lats = processedMarkers.map(m => m.coordinates.latitude);
    const lngs = processedMarkers.map(m => m.coordinates.longitude);
    
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);

    mapRef.current?.setCameraPosition({
      coordinates: { latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2 },
      zoom: processedMarkers.length === 1 ? 14 : 10,
      duration: 700,
    });
  };

  useEffect(() => {
    const timer = setTimeout(fitAllMarkers, 1000);
    return () => clearTimeout(timer);
  }, [processedMarkers.length]);

  const handleMarkerClick = (marker) => {
    // In markers prop mode, we need to extract the ID and find our data
    const id = marker.id;
    const found = processedMarkers.find(m => m.id === id);
    if (!found) return;

    if (found.type === 'apiary') {
      onSelectApiary?.(found.data);
    } else if (found.parentApiaryId) {
      const parent = apiaries.find(a => a._id === found.parentApiaryId);
      if (parent) onSelectApiary?.(parent);
    }
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        markers={processedMarkers}
        onMarkerClick={handleMarkerClick}
        colorScheme="DARK"
        uiSettings={{
          compassEnabled: false,
          myLocationButtonEnabled: true,
          zoomControlsEnabled: true,
        }}
        cameraPosition={{
          coordinates: processedMarkers.length > 0 ? processedMarkers[0].coordinates : { latitude: 46.8534, longitude: 2.3522 },
          zoom: 5
        }}
      />

      <TouchableOpacity 
        style={[styles.recenterBtn, { width: s(44), height: s(44), borderRadius: s(12) }]} 
        onPress={fitAllMarkers}
      >
        <Feather name="maximize-2" size={s(18)} color="#ffffff" />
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
});
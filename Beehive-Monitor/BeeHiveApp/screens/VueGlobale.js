/**
 * VueGlobale - single-hive digital apiary dashboard (landscape tablet).
 * Registered as "DetailsRuche" in navigation.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, SafeAreaView,
  ScrollView, Alert, Platform, ImageBackground,
  StatusBar as RNStatusBar, Dimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';

import BentoGrid from '../components/BentoGrid';
import SideNav from '../components/SideNav';
import StatusPill from '../components/StatusPill';
import InterventionsView from '../components/InterventionsView';


import { s } from '../src/utils/scaling';
import { useHiveData } from '../context/HiveDataContext';
import { getApiURL } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';

const BORDER_TINT = '#f0ede8';
const STATUSBAR_HEIGHT = Platform.OS === 'android' ? (RNStatusBar.currentHeight || 24) : 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

const getColonyAge = (dateStr) => {
  if (!dateStr) return '--';
  const b = new Date(dateStr);
  if (isNaN(b)) return '--';
  const n = new Date();
  let y = n.getFullYear() - b.getFullYear();
  let m = n.getMonth() - b.getMonth();
  let d = n.getDate() - b.getDate();
  if (d < 0) {
    m -= 1;
    const prevMonth = new Date(n.getFullYear(), n.getMonth(), 0);
    d += prevMonth.getDate();
  }
  if (m < 0) { y -= 1; m += 12; }

  const parts = [];
  if (y > 0) parts.push(`${y} ${y > 1 ? 'ans' : 'an'}`);
  if (m > 0) parts.push(`${m} mois`);
  if (d > 0) parts.push(`${d} ${d > 1 ? 'jours' : 'jour'}`);

  if (parts.length === 0) return "Aujourd'hui";
  if (parts.length === 1) return parts[0];
  const lastPart = parts.pop();
  return `${parts.join(', ')} et ${lastPart}`;
};

const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleDateString('fr-FR');
};

const getWeatherDesc = (code) => {
  if (code === 0) return 'Ciel dégagé';
  if (code >= 1 && code <= 3) return 'Partiellement nuageux';
  if (code >= 45 && code <= 48) return 'Brouillard';
  if (code >= 51 && code <= 67) return 'Pluie';
  if (code >= 71 && code <= 77) return 'Neige';
  if (code >= 80 && code <= 82) return 'Averses';
  if (code >= 95) return 'Orageux';
  return 'Variable';
};
// ── Main Screen ───────────────────────────────────────────────────────────────

export default function VueGlobale({ route, navigation }) {
  const { rucheId, ruche: routeRuche } = route.params || {};
  const { hiveData } = useHiveData();

  const [rucheDetails, setRucheDetails] = useState(routeRuche || null);
  const [weather, setWeather] = useState({ temp: '–', condition: '–' });
  const [activeTab, setActiveTab] = useState('Vue globale');
  const [backgroundImage, setBackgroundImage] = useState(null);

  const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

  const nodeId = rucheDetails?.nodeId?.toString() || null;
  const currentData = nodeId ? (hiveData[nodeId] || {}) : {};
  const hasData = !!currentData.temperature;

  useEffect(() => {
    if (nodeId) {
      console.log(`[VueGlobale] Active NodeID: ${nodeId}. Data available: ${hasData}. Status: ${currentData.prediction?.current}`);
    }
  }, [nodeId, hasData, currentData.prediction?.current]);

  // Derive dynamic temp for StatusPill from MQTT (FIX: no more static)
  const liveTemp = currentData.temperature?.current || weather.temp;
  // Derive colony age from ruche.dateCreation (FIX: no hardcoded date)
  const colonyAge = getColonyAge(rucheDetails?.dateCreation || rucheDetails?.createdAt);

  // ── Data fetching ─────────────────────────────────────────────────────────

  useEffect(() => { if (rucheId) fetchData(); }, [rucheId]);

  useEffect(() => {
    if (!rucheDetails) return;
    const loc = rucheDetails.rucherId?.localisation || {};
    const place = loc.adresse || rucheDetails.location || rucheDetails.rucherId?.nom;
    if (place) fetchWeather(loc.lat, loc.lng, place);
  }, [rucheDetails]);

  // Sync background image when rucheDetails or photo updates
  useEffect(() => {
    if (rucheDetails?.photo) {
      const fullUrl = rucheDetails.photo.startsWith('http')
        ? rucheDetails.photo
        : `${getApiURL().replace('/api', '')}${rucheDetails.photo}`;
      setBackgroundImage(fullUrl);
    }
  }, [rucheDetails?.photo]);

  const fetchData = async () => {
    try {
      const res = await fetch(`${getApiURL()}/ruches/${rucheId}`);
      const data = await res.json();
      setRucheDetails(data);
    } catch (err) { console.error('Fetch error:', err); }
  };

  const lastWeatherFetch = useRef({ time: 0, lat: null, lng: null });

  const fetchWeather = async (lat, lng, placeName) => {
    // Throttling: 30 minutes
    const now = Date.now();
    const isSameLoc = lastWeatherFetch.current.lat === lat && lastWeatherFetch.current.lng === lng;
    if (isSameLoc && now - lastWeatherFetch.current.time < 30 * 60 * 1000) return;

    try {
      let fLat = lat, fLng = lng;
      if (!fLat || !fLng) {
        const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(placeName)}&count=1&language=fr&format=json`);
        const geo = await geoRes.json();
        if (geo.results?.length > 0) { fLat = geo.results[0].latitude; fLng = geo.results[0].longitude; }
      }
      if (fLat && fLng) {
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${fLat}&longitude=${fLng}&current=temperature_2m,weather_code,precipitation,rain&timezone=Europe%2FParis`);
        const d = await res.json();
        if (d.current) {
          lastWeatherFetch.current = { time: now, lat: fLat, lng: fLng };
          setWeather({
            temp: `${Math.round(d.current.temperature_2m)}°C`,
            condition: getWeatherDesc(d.current.weather_code),
            precipitation: d.current.precipitation ?? 0
          });
        }
      }
    } catch (err) { console.error('Weather error:', err); }
  };

  // ── Actions ───────────────────────────────────────────────────────────────

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.7
    });

    if (!result.canceled) {
      const localUri = result.assets[0].uri;
      setBackgroundImage(localUri); // optimistic update

      // Upload to backend
      try {
        const formData = new FormData();

        if (Platform.OS === 'web') {
          // On web, we need to fetch the blob from the local URI
          const response = await fetch(localUri);
          const blob = await response.blob();
          formData.append('photo', blob, `hive-${rucheId}.jpg`);
        } else {
          // @ts-ignore
          formData.append('photo', {
            uri: Platform.OS === 'ios' ? localUri.replace('file://', '') : localUri,
            name: `hive-${rucheId}.jpg`,
            type: 'image/jpeg',
          });
        }

        const res = await fetch(`${getApiURL()}/ruches/${rucheId}/photo`, {
          method: 'POST',
          body: formData,
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        });

        if (res.ok) {
          const data = await res.json();
          console.log('Photo uploaded successfully:', data.photoUrl);
          // Update local details to keep in sync
          setRucheDetails(prev => prev ? { ...prev, photo: data.photoUrl } : prev);
        } else {
          const errData = await res.json();
          console.error('Failed to upload photo:', errData.message);
          Alert.alert('Erreur', 'Impossible de sauvegarder la photo sur le serveur.');
        }
      } catch (err) {
        console.error('Upload error:', err);
        Alert.alert('Erreur réseau', 'Vérifiez votre connexion au serveur.');
      }
    }
  };

  const placeholderAction = (label) => Alert.alert(label, 'Fonctionnalité disponible prochainement.', [{ text: 'OK' }]);

  if (!fontsLoaded) return null;

  // ── Alerts derived from prediction ────────────────────────────────────────

  const prediction = currentData.prediction?.current || 'Active';
  const hasPredictionAlert = prediction !== 'Active';

  // Build alerts list from prediction
  const alerts = [];
  if (hasPredictionAlert) {
    alerts.push({ id: 'pred', type: 'urgent', message: `Prédiction : ${prediction}`, timestamp: Date.now() });
  }

  // ── Tab content renderer ──────────────────────────────────────────────────

  const renderTabContent = () => {
    if (activeTab === 'Vue globale') {
      return (
        <BentoGrid
          hive={{
            name: rucheDetails?.nom || 'Chargement...',
            location: rucheDetails?.location || '',
            createdAt: formatDate(rucheDetails?.dateCreation || rucheDetails?.createdAt),
            type: rucheDetails?.typeRuche || 'Non spécifié',
            swarmType: rucheDetails?.typeEssaim || 'Non spécifié',
          }}
          queen={{
            breed: rucheDetails?.reine?.race || '',
            date: rucheDetails?.reine?.anneeMarquage?.toString() || '',
            marquageColor: rucheDetails?.reine?.marquageCouleur || '#2196F3',
          }}
          sensors={currentData}
          lastUpdated={currentData.lastUpdated}
          prediction={prediction}
        />
      );
    }
    if (activeTab === 'Intervention') {
      return <InterventionsView nodeId={nodeId} rucheId={rucheId} />;
    }
    // Détection tab
    return (
      <View style={styles.detectionPlaceholder}>
        <Feather name="activity" size={48} color={Colors.onSurfaceVariant} />
        <Text style={styles.detectionText}>Analyse en cours...</Text>
      </View>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.root}>
      {/* ── TOP BAR ──────────────────────────────────────────────────────── */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} activeOpacity={0.7} onPress={() => navigation.goBack()}>
          <Feather name="chevron-left" size={24} color={Colors.onSurface} />
          <Text style={styles.backText}>{rucheDetails?.rucherId?.nom || 'Retour'}</Text>
        </TouchableOpacity>

        <Text style={styles.hiveName} numberOfLines={1}>
          {rucheDetails?.nom || 'Chargement...'}
        </Text>

        <View style={{ flex: 1 }} />

        <StatusPill age={colonyAge} />
      </View>

      {/* ── CONTENT - SideNav circles over background + right panel ────── */}
      <View style={styles.contentArea}>
        {/* LEFT SIDE - hive background image + SideNav circles */}
        <ImageBackground
          source={backgroundImage ? { uri: backgroundImage } : require('../assets/hive_bg.png')}
          style={styles.leftImagePanel}
          imageStyle={styles.leftImage}
          resizeMode="cover"
        >
          <View style={styles.leftOverlay} />
          <SideNav activeTab={activeTab} onTabChange={setActiveTab} onPickImage={pickImage} />
        </ImageBackground>

        {/* RIGHT COLUMN - tab content (no inline tab bar, SideNav controls tabs) */}
        <View style={styles.rightCol}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.tabContentScroll}>
            {!hasData && activeTab === 'Vue globale' ? (
              <View style={styles.waitingState}>
                <Feather name="wifi" size={40} color={Colors.onSurfaceVariant} />
                <Text style={styles.waitingText}>En attente de données...</Text>
              </View>
            ) : renderTabContent()}
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },

  /* Top bar - includes paddingTop to clear the Android status bar */
  topBar: {
    height: s(64) + STATUSBAR_HEIGHT, paddingTop: STATUSBAR_HEIGHT,
    backgroundColor: Colors.surface, flexDirection: 'row',
    alignItems: 'center', paddingHorizontal: s(Spacing.lg),
    borderBottomWidth: 1, borderBottomColor: BORDER_TINT, gap: s(Spacing.md),
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', minWidth: s(48), minHeight: s(48), gap: s(4) },
  backText: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurface },
  hiveName: { fontSize: s(28), fontFamily: FontFamily.bold, color: Colors.onSurface, maxWidth: s(320) },

  /* Content area */
  contentArea: { flex: 1, flexDirection: 'row' },

  /* Left image panel - hive bg + SideNav circles */
  leftImagePanel: { width: '40%', height: '100%' },
  leftImage: { width: '100%', height: '100%' },
  leftOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },

  /* Right column */
  rightCol: { width: '60%' },
  tabContentScroll: { padding: s(Spacing.lg), paddingBottom: s(40) },

  /* Waiting state */
  waitingState: { flex: 1, minHeight: s(300), alignItems: 'center', justifyContent: 'center', gap: s(Spacing.md) },
  waitingText: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },

  /* Détection placeholder */
  detectionPlaceholder: { flex: 1, minHeight: s(300), alignItems: 'center', justifyContent: 'center', gap: s(Spacing.md) },
  detectionText: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },


});

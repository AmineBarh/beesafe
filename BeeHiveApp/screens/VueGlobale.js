/**
 * VueGlobale - single-hive digital apiary dashboard (landscape tablet).
 * Registered as "DetailsRuche" in navigation.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert, Platform, ImageBackground,
  StatusBar as RNStatusBar, Dimensions, Modal, TextInput
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import DateTimePicker from '@react-native-community/datetimepicker';

import BentoGrid from '../components/dashboard/BentoGrid';
import SideNav from '../components/navigation/SideNav';
import StatusPill from '../components/ui/StatusPill';
import InterventionsView from '../components/interventions/InterventionsView';


import { s } from '../src/utils/scaling';
import { useHiveData } from '../context/HiveDataContext';
import { getApiURL, apiFetch } from '../src/api';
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
  const insets = useSafeAreaInsets();
  const { rucheId, ruche: routeRuche } = route.params || {};
  const { hiveData } = useHiveData();

  const [rucheDetails, setRucheDetails] = useState(routeRuche || null);
  const [weather, setWeather] = useState({ temp: '–', condition: '–' });
  const [activeTab, setActiveTab] = useState('Vue globale');
  const [backgroundImage, setBackgroundImage] = useState(null);

  // Modals et formulaires d'édition
  const [editHiveModalVisible, setEditHiveModalVisible] = useState(false);
  const [editHiveForm, setEditHiveForm] = useState({ dateCreation: '', typeRuche: '', typeEssaim: '' });
  const [showDatePicker, setShowDatePicker] = useState(false);

  const [editQueenModalVisible, setEditQueenModalVisible] = useState(false);
  const [editQueenForm, setEditQueenForm] = useState({ anneeMarquage: '', race: '', marquageCouleur: '' });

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
      const res = await apiFetch(`/ruches/${rucheId}`);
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
        const geoRes = await apiFetch(`/weather/geocoding?name=${encodeURIComponent(placeName)}&count=1&language=fr&format=json`);
        const geo = await geoRes.json();
        if (geo.results?.length > 0) { fLat = geo.results[0].latitude; fLng = geo.results[0].longitude; }
      }
      if (fLat && fLng) {
        const res = await apiFetch(`/weather/forecast?latitude=${fLat}&longitude=${fLng}&current=temperature_2m,weather_code,precipitation,rain,wind_speed_10m&timezone=Europe%2FParis`);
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

        const res = await apiFetch(`/ruches/${rucheId}/photo`, {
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

  const handleSaveHiveInfo = async () => {
    try {
      const res = await apiFetch(`/ruches/${rucheId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateCreation: editHiveForm.dateCreation,
          typeRuche: editHiveForm.typeRuche,
          typeEssaim: editHiveForm.typeEssaim,
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        setRucheDetails(updated);
        setEditHiveModalVisible(false);
      } else {
        const err = await res.json();
        Alert.alert('Erreur', err.message || 'Impossible de sauvegarder les modifications.');
      }
    } catch (e) {
      console.error(e);
      Alert.alert('Erreur', 'Impossible de se connecter au serveur.');
    }
  };

  const handleSaveQueenInfo = async () => {
    try {
      let markingColor = editQueenForm.marquageCouleur;
      const year = parseInt(editQueenForm.anneeMarquage);
      if (!isNaN(year)) {
        const digit = year % 5;
        switch (digit) {
          case 1: markingColor = '#FFFFFF'; break;
          case 2: markingColor = '#FFFF00'; break;
          case 3: markingColor = '#FF0000'; break;
          case 4: markingColor = '#4CAF50'; break;
          case 0: markingColor = '#2196F3'; break;
        }
      }

      const res = await apiFetch(`/ruches/${rucheId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reine: {
            anneeMarquage: isNaN(year) ? undefined : year,
            race: editQueenForm.race,
            marquageCouleur: markingColor || '#FFFFFF',
          },
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        setRucheDetails(updated);
        setEditQueenModalVisible(false);
      } else {
        const err = await res.json();
        Alert.alert('Erreur', err.message || 'Impossible de sauvegarder les modifications.');
      }
    } catch (e) {
      console.error(e);
      Alert.alert('Erreur', 'Impossible de se connecter au serveur.');
    }
  };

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
          nodeId={nodeId}
          lastUpdated={currentData.lastUpdated}
          prediction={prediction}
          onEditHive={() => {
            setEditHiveForm({
              dateCreation: rucheDetails?.dateCreation || '',
              typeRuche: rucheDetails?.typeRuche || '',
              typeEssaim: rucheDetails?.typeEssaim || '',
            });
            setEditHiveModalVisible(true);
          }}
          onEditQueen={() => {
            setEditQueenForm({
              anneeMarquage: rucheDetails?.reine?.anneeMarquage?.toString() || '',
              race: rucheDetails?.reine?.race || '',
              marquageCouleur: rucheDetails?.reine?.marquageCouleur || '',
            });
            setEditQueenModalVisible(true);
          }}
        />
      );
    }
    if (activeTab === 'Intervention') {
      const realRucherId = typeof rucheDetails?.rucherId === 'object'
        ? rucheDetails?.rucherId?._id
        : rucheDetails?.rucherId;
      return <InterventionsView nodeId={nodeId} rucheId={rucheId} rucherId={realRucherId} />;
    }
    // Détection tab
    return (
      <View style={styles.detectionContainer}>
        {/* Header */}
        <View style={styles.detectionHeader}>
          <Feather name="aperture" size={s(28)} color={Colors.primary} />
          <Text style={styles.detectionTitle}>Détection IA</Text>
        </View>
        <Text style={styles.detectionSubtitle}>
          Utilisez la caméra de votre appareil pour détecter en temps réel la reine et les faux-bourdons dans la ruche.
        </Text>

        {/* Main CTA cards */}
        <TouchableOpacity
          style={[styles.detectionCard, { marginBottom: s(16) }]}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('Detection', { mode: 'queen_drone' })}
        >
          <View style={styles.detectionCardIcon}>
            <Feather name="camera" size={s(28)} color={Colors.onPrimary} />
          </View>
          <View style={styles.detectionCardBody}>
            <Text style={styles.detectionCardTitle}>Détection Reine & Bourdons</Text>
            <Text style={styles.detectionCardDesc}>Modèle YOLO11 • Détection et classification temps réel</Text>
          </View>
          <Feather name="chevron-right" size={s(20)} color={Colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.detectionCard, { marginBottom: s(16) }]}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('Detection', { mode: 'queen_place' })}
        >
          <View style={[styles.detectionCardIcon, { backgroundColor: '#FF9500' }]}>
            <Feather name="grid" size={s(28)} color="#fff" />
          </View>
          <View style={styles.detectionCardBody}>
            <Text style={styles.detectionCardTitle}>Localisation de la Reine</Text>
            <Text style={styles.detectionCardDesc}>Quadrillage 3x3 • Repérage spatial stable</Text>
          </View>
          <Feather name="chevron-right" size={s(20)} color={Colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.detectionCard, { marginBottom: s(24) }]}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('FrameAnalysis', {
            rucheId,
            nodeId,
            rucheName: rucheDetails?.nom || rucheDetails?.name || null,
          })}
        >
          <View style={[styles.detectionCardIcon, { backgroundColor: '#34C759' }]}>
            <Feather name="sliders" size={s(28)} color="#fff" />
          </View>
          <View style={styles.detectionCardBody}>
            <Text style={styles.detectionCardTitle}>Analyse de Cadre IA</Text>
            <Text style={styles.detectionCardDesc}>YOLOv11s • 6 classes • Photo unique • Diagnostic couvain</Text>
          </View>
          <Feather name="chevron-right" size={s(20)} color={Colors.primary} />
        </TouchableOpacity>

        {/* Info pills */}
        <View style={styles.detectionInfoRow}>
          <View style={styles.infoPill}>
            <Feather name="cpu" size={s(13)} color={Colors.onSurfaceVariant} />
            <Text style={styles.infoPillText}>On-device AI</Text>
          </View>
          <View style={styles.infoPill}>
            <Feather name="wifi-off" size={s(13)} color={Colors.onSurfaceVariant} />
            <Text style={styles.infoPillText}>Hors-ligne</Text>
          </View>
          <View style={styles.infoPill}>
            <Feather name="shield" size={s(13)} color={Colors.onSurfaceVariant} />
            <Text style={styles.infoPillText}>Données locales</Text>
          </View>
        </View>
      </View>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={[styles.root, {
      paddingTop: Platform.OS === 'web' ? 0 : insets.top,
      paddingLeft: Platform.OS === 'web' ? 0 : insets.left,
      paddingRight: Platform.OS === 'web' ? 0 : insets.right,
      paddingBottom: Platform.OS === 'web' ? 0 : insets.bottom,
    }]}>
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

      {/* ── Modal d'édition des infos de la ruche ── */}
      <Modal
        visible={editHiveModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEditHiveModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Modifier les infos de la ruche</Text>
              <TouchableOpacity onPress={() => setEditHiveModalVisible(false)} style={styles.modalCloseBtn}>
                <Feather name="x" size={s(20)} color={Colors.onSurface} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Date de création</Text>
                {Platform.OS === 'web' ? (
                  <input
                    type="date"
                    value={editHiveForm.dateCreation ? editHiveForm.dateCreation.split('T')[0] : ''}
                    onChange={(e) => setEditHiveForm(prev => ({ ...prev, dateCreation: e.target.value }))}
                    style={{
                      backgroundColor: Colors.surfaceContainerLow,
                      border: `1px solid ${Colors.surfaceContainer}`,
                      borderRadius: Radius.md,
                      padding: `${s(16)}px ${s(20)}px`,
                      fontSize: `${s(16)}px`,
                      color: Colors.onSurface,
                      fontFamily: FontFamily.body,
                      width: '100%',
                      boxSizing: 'border-box',
                      outline: 'none'
                    }}
                  />
                ) : (
                  <>
                    <TouchableOpacity onPress={() => setShowDatePicker(true)} activeOpacity={0.8}>
                      <View pointerEvents="none">
                        <TextInput
                          style={styles.textInput}
                          value={editHiveForm.dateCreation ? editHiveForm.dateCreation.split('T')[0] : ''}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor="#999"
                          editable={false}
                        />
                      </View>
                    </TouchableOpacity>
                    {showDatePicker && (
                      <DateTimePicker
                        value={
                          editHiveForm.dateCreation && !isNaN(new Date(editHiveForm.dateCreation).getTime())
                            ? new Date(editHiveForm.dateCreation)
                            : new Date()
                        }
                        mode="date"
                        display="default"
                        onChange={(event, selectedDate) => {
                          setShowDatePicker(Platform.OS === 'ios');
                          if (selectedDate) {
                            setEditHiveForm(prev => ({ ...prev, dateCreation: selectedDate.toISOString().split('T')[0] }));
                          }
                        }}
                      />
                    )}
                  </>
                )}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Type de Ruche</Text>
                <View style={styles.pillRow}>
                  {[
                    'Ruche DADANT 10 cadres',
                    'Ruche DADANT 12 cadres',
                    'Ruchette 5 cadres',
                    'Ruchette 6 cadres'
                  ].map((type) => (
                    <TouchableOpacity
                      key={type}
                      style={[styles.pillBtn, editHiveForm.typeRuche === type && styles.pillBtnActive]}
                      onPress={() => setEditHiveForm(prev => ({ ...prev, typeRuche: type }))}
                    >
                      <Text style={[styles.pillText, editHiveForm.typeRuche === type && styles.pillTextActive]}>
                        {type}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Type d'essaim</Text>
                <TextInput
                  style={styles.textInput}
                  value={editHiveForm.typeEssaim}
                  onChangeText={(val) => setEditHiveForm(prev => ({ ...prev, typeEssaim: val }))}
                  placeholder="Saisir ou choisir ci-dessous..."
                  placeholderTextColor="#999"
                />
                <View style={styles.pillRow}>
                  {['Division', 'Essaim naturel', 'Essaim artificiel', 'Paquet d\'abeilles'].map((essaim) => (
                    <TouchableOpacity
                      key={essaim}
                      style={[styles.pillBtn, editHiveForm.typeEssaim === essaim && styles.pillBtnActive]}
                      onPress={() => setEditHiveForm(prev => ({ ...prev, typeEssaim: essaim }))}
                    >
                      <Text style={[styles.pillText, editHiveForm.typeEssaim === essaim && styles.pillTextActive]}>
                        {essaim}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setEditHiveModalVisible(false)} style={styles.modalCancelBtn}>
                <Text style={styles.modalCancelText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveHiveInfo} style={styles.modalSaveBtn}>
                <Text style={styles.modalSaveText}>Enregistrer</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Modal d'édition des infos de la reine ── */}
      <Modal
        visible={editQueenModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEditQueenModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Modifier les infos de la reine</Text>
              <TouchableOpacity onPress={() => setEditQueenModalVisible(false)} style={styles.modalCloseBtn}>
                <Feather name="x" size={s(20)} color={Colors.onSurface} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Année de naissance</Text>
                <TextInput
                  style={styles.textInput}
                  value={editQueenForm.anneeMarquage}
                  onChangeText={(val) => setEditQueenForm(prev => ({ ...prev, anneeMarquage: val }))}
                  keyboardType="numeric"
                  placeholder="Ex: 2026"
                  placeholderTextColor="#999"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Race</Text>
                <TextInput
                  style={styles.textInput}
                  value={editQueenForm.race}
                  onChangeText={(val) => setEditQueenForm(prev => ({ ...prev, race: val }))}
                  placeholder="Saisir ou choisir ci-dessous..."
                  placeholderTextColor="#999"
                />
                <View style={styles.pillRow}>
                  {['Buckfast', 'Carnica', 'Caucasienne', 'Noire'].map((race) => (
                    <TouchableOpacity
                      key={race}
                      style={[styles.pillBtn, editQueenForm.race === race && styles.pillBtnActive]}
                      onPress={() => setEditQueenForm(prev => ({ ...prev, race: race }))}
                    >
                      <Text style={[styles.pillText, editQueenForm.race === race && styles.pillTextActive]}>
                        {race}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setEditQueenModalVisible(false)} style={styles.modalCancelBtn}>
                <Text style={styles.modalCancelText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveQueenInfo} style={styles.modalSaveBtn}>
                <Text style={styles.modalSaveText}>Enregistrer</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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

  /* Détection tab styles */
  detectionContainer: { flex: 1, padding: s(Spacing.lg) },
  detectionHeader: { flexDirection: 'row', alignItems: 'center', gap: s(12), marginBottom: s(8) },
  detectionTitle: { fontSize: s(24), fontFamily: FontFamily.bold, color: Colors.onSurface },
  detectionSubtitle: { fontSize: s(15), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginBottom: s(32), lineHeight: s(22) },
  detectionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: s(20),
    borderRadius: s(Radius.lg),
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
    marginBottom: s(24),
  },
  detectionCardIcon: {
    width: s(56),
    height: s(56),
    borderRadius: s(16),
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(16),
  },
  detectionCardBody: { flex: 1 },
  detectionCardTitle: { fontSize: s(18), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(4) },
  detectionCardDesc: { fontSize: s(14), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
  detectionInfoRow: { flexDirection: 'row', gap: s(12), flexWrap: 'wrap' },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: Colors.surfaceContainerLow,
    paddingHorizontal: s(12),
    paddingVertical: s(6),
    borderRadius: s(Radius.full),
  },
  infoPillText: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant },

  /* Modal styling */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: s(500),
    backgroundColor: Colors.surface,
    borderRadius: s(Radius.lg),
    padding: s(24),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(20),
  },
  modalTitle: {
    fontSize: s(20),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  modalCloseBtn: {
    padding: s(4),
  },
  formGroup: {
    marginBottom: s(16),
  },
  formLabel: {
    fontSize: s(12),
    fontFamily: FontFamily.bold,
    color: Colors.onSurfaceVariant,
    marginBottom: s(6),
  },
  textInput: {
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
    borderRadius: Radius.md,
    paddingHorizontal: s(20),
    height: s(56),
    fontSize: s(16),
    fontFamily: FontFamily.body,
    color: Colors.onSurface,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(8),
    marginTop: s(8),
  },
  pillBtn: {
    backgroundColor: Colors.surfaceContainer,
    paddingHorizontal: s(12),
    paddingVertical: s(6),
    borderRadius: s(Radius.full),
    borderWidth: 1,
    borderColor: BORDER_TINT,
  },
  pillBtnActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  pillText: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },
  pillTextActive: {
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: s(12),
    marginTop: s(24),
  },
  modalCancelBtn: {
    paddingHorizontal: s(16),
    paddingVertical: s(10),
    borderRadius: s(Radius.md),
    borderWidth: 1,
    borderColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: s(14),
    fontFamily: FontFamily.bold,
    color: Colors.primary,
  },
  modalSaveBtn: {
    paddingHorizontal: s(20),
    paddingVertical: s(10),
    borderRadius: s(Radius.md),
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: s(14),
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },
});

import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ImageBackground,
  TouchableOpacity,
  ScrollView,
  Dimensions,
  StatusBar as RNStatusBar,
  useWindowDimensions,
  Platform
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { s } from '../src/utils/scaling';
import { Colors } from '../src/theme';
import { useHiveData } from '../context/HiveDataContext';
import SideNav from '../components/navigation/SideNav';
import InterventionsView from '../components/interventions/InterventionsView';

// ── Helpers ───────────────────────────────────────────────────────────────────
const getColonyAge = (dateStr) => {
  if (!dateStr) return '--';
  const [day, month, year] = dateStr.split('-').map(Number);
  const birth = new Date(year, month - 1, day);
  if (isNaN(birth)) return '--';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    days += prevMonth.getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  
  const parts = [];
  if (years > 0) parts.push(`${years} ${years > 1 ? 'ans' : 'an'}`);
  if (months > 0) parts.push(`${months} mois`);
  if (days > 0) parts.push(`${days} ${days > 1 ? 'jours' : 'jour'}`);

  if (parts.length === 0) return "Aujourd'hui";
  if (parts.length === 1) return parts[0];
  const lastPart = parts.pop();
  return `${parts.join(', ')} et ${lastPart}`;
};

const CREATION_DATE = '22-04-2024';

export default function InterventionScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  const { nodeId } = route.params || { nodeId: '3' };
  const { hiveData } = useHiveData();
  const currentData = hiveData[nodeId] || {};

  const [backgroundImage, setBackgroundImage] = useState(null);
  const [activeTab, setActiveTab] = useState('Intervention');

  const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [16, 9],
      quality: 1,
    });
    if (!result.canceled) setBackgroundImage(result.assets[0].uri);
  };

  if (!fontsLoaded) return null;

  return (
    <View style={[
      styles.container,
      {
        paddingTop: isWeb ? 0 : insets.top,
        paddingLeft: isWeb ? 0 : insets.left,
        paddingRight: isWeb ? 0 : insets.right,
        paddingBottom: isWeb ? 0 : insets.bottom,
      }
    ]}>
      <StatusBar style="light" />

      <ImageBackground
        source={backgroundImage ? { uri: backgroundImage } : require('../assets/hive_bg.jpg')}
        style={styles.background}
        resizeMode="cover"
      >
        <View style={styles.overlay} />

        <View style={styles.contentWrapper}>
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
              <Ionicons name="arrow-back" size={20} color={Colors.onSurface} />
              <Text style={styles.backButtonText}>Précédent</Text>
            </TouchableOpacity>

            <View style={styles.infoPill}>
              <Text style={styles.pillAge}>{getColonyAge(CREATION_DATE)}</Text>
            </View>
          </View>

          {/* Main Layout */}
          <View style={styles.mainLayout}>

            {/* Left Zone - NAVIGATION CIRCLES (Staggered) */}
            <SideNav
              activeTab={activeTab}
              navigation={navigation}
              onPickImage={pickImage}
              nodeId={nodeId}
            />

            {/* Right Zone - INTERVENTION HISTORY */}
            <View style={styles.rightZone}>
              <ScrollView showsVerticalScrollIndicator={false}>
                <InterventionsView nodeId={nodeId} />
              </ScrollView>
            </View>
          </View>
        </View>
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  background: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  contentWrapper: {
    flex: 1,
    zIndex: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: s(24),
    paddingTop: s(16),
    paddingBottom: s(8),
    zIndex: 10
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingVertical: s(10),
    paddingHorizontal: s(20),
    borderRadius: s(30),
  },
  backButtonText: { fontFamily: 'DMSans_700Bold', marginLeft: s(6), color: Colors.onSurface, fontSize: s(14) },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(92, 92, 92, 1)',
    paddingVertical: s(12),
    paddingHorizontal: s(22),
    borderRadius: s(40)
  },
  pillAge: { color: Colors.surface, fontSize: s(18), fontFamily: 'DMSans_700Bold' },
  pillSep: { color: 'rgba(255,255,255,0.4)', fontSize: s(18) },
  pillTemp: { color: Colors.surface, fontSize: s(20), fontFamily: 'DMSans_700Bold' },
  pillCondition: { color: 'rgba(255,255,255,0.85)', fontSize: s(14), fontFamily: 'DMSans_400Regular' },
  mainLayout: { flex: 1, flexDirection: 'row' },
  changePhotoText: { color: Colors.surface, fontSize: s(13), fontFamily: 'DMSans_400Regular' },
  rightZone: { width: '60%', flex: 1, paddingHorizontal: s(12), paddingBottom: s(16) },
});

import React from 'react';
import { View, TouchableOpacity, Text, StyleSheet, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../src/theme';

import { s } from '../../src/utils/scaling';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

export default function SideNav({ activeTab, onTabChange, onPickImage }) {
  // Responsive sizing logic
  // Since SideNav is in a 40% width container, we calculate base sizes relative to that
  const containerWidth = SCREEN_W * 0.4;
  const containerHeight = Math.max(0, SCREEN_H - s(64)); // subtracting topBar height approx

  // Calculate circle size: ideally ~40% of container width, but capped for large tablets
  const baseCircleSize = Math.max(0, Math.min(containerWidth * 0.45, containerHeight * 0.22));
  const activeScale = 1.15;

  const handleTabPress = (tab) => {
    if (tab === activeTab) return;
    onTabChange?.(tab);
  };

  const getCircleStyle = (tabName, positionStyle) => {
    const isActive = activeTab === tabName;
    const size = isActive ? baseCircleSize * activeScale : baseCircleSize;
    
    return [
      styles.circleTab,
      {
        width: size,
        height: size,
        borderRadius: size / 2,
      },
      positionStyle,
      isActive && styles.circleTabActive,
    ];
  };

  return (
    <View style={styles.leftZone}>
      <TouchableOpacity
        style={getCircleStyle('Vue globale', styles.tabTop)}
        onPress={() => handleTabPress('Vue globale')}
        activeOpacity={0.75}
      >
        <Text style={[
          styles.circleTabText, 
          { fontSize: baseCircleSize * 0.12 },
          activeTab === 'Vue globale' && styles.circleTabTextActive
        ]}>
          Vue globale
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={getCircleStyle('Intervention', styles.tabMiddle)}
        onPress={() => handleTabPress('Intervention')}
        activeOpacity={0.75}
      >
        <Text style={[
          styles.circleTabText, 
          { fontSize: baseCircleSize * 0.12 },
          activeTab === 'Intervention' && styles.circleTabTextActive
        ]}>
          Intervention
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={getCircleStyle('Détection', styles.tabBottom)}
        onPress={() => handleTabPress('Détection')}
        activeOpacity={0.75}
      >
        <Text style={[
          styles.circleTabText, 
          { fontSize: baseCircleSize * 0.12 },
          activeTab === 'Détection' && styles.circleTabTextActive
        ]}>
          Détection
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.changePhotoBtn} onPress={onPickImage} activeOpacity={0.7}>
        <Ionicons name="camera-outline" size={s(18)} color="#fff" />
        <Text style={styles.changePhotoText}>Changer photo</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  leftZone: {
    flex: 1,
    position: 'relative',
    width: '100%',
    height: '100%',
  },
  circleTab: {
    position: 'absolute',
    backgroundColor: '#5050508c',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(12),
  },
  circleTabActive: {
    backgroundColor: '#fffffff2',
    borderWidth: s(3),
    borderColor: Colors.primary,
    zIndex: 10,
  },
  circleTabText: {
    color: '#fff',
    fontFamily: 'DMSans_700Bold',
    textAlign: 'center',
  },
  circleTabTextActive: {
    color: Colors.onPrimary,
  },
  // Unified anchoring using percentages and consistent horizontal offsets
  tabTop: {
    top: '12%',
    right: '15%',
  },
  tabMiddle: {
    top: '40%',
    left: '15%',
  },
  tabBottom: {
    bottom: '15%',
    right: '15%',
  },
  changePhotoBtn: {
    position: 'absolute',
    bottom: s(24),
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: '#ffffff26',
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(20),
  },
  changePhotoText: {
    color: '#fff',
    fontSize: s(12),
    fontFamily: 'DMSans_400Regular',
  },
});
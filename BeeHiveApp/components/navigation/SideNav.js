import React from 'react';
import {
  View,
  TouchableOpacity,
  Text,
  StyleSheet,
  ImageBackground,
  Platform,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Stop, Rect, RadialGradient } from 'react-native-svg';
import { Colors, FontFamily } from '../../src/theme';
import { s } from '../../src/utils/scaling';

// Panel-local scaler — YOUR screen is the design reference.
// On screens ≥ 1024 px (your device): sp(v) = v exactly, no scaling up.
// On smaller screens (phones / small tablets): scales down proportionally.
const { width: SCREEN_W } = Dimensions.get('window');
const BASE_DESIGN_W = 1024; // your reference screen width
const sp = (v) => Math.round(v * Math.min(SCREEN_W / BASE_DESIGN_W, 1));

// ── Design tokens ────────────────────────────────────────────────────────────
const GRAD_TOP    = '#4a3a24';
const GRAD_BOTTOM = '#241a10';
const AMBER_RGBA  = '#ffb43c2e';

const TABS = [
  { id: 'Vue globale',  shortLabel: 'Globale',   icon: 'grid-outline'      },
  { id: 'Intervention', shortLabel: 'Interv.',   icon: 'clipboard-outline' },
  { id: 'Détection',    shortLabel: 'Détection', icon: 'sparkles-outline'  },
];

// ── Default gradient panel (no user photo) ──────────────────────────────────
function DefaultBackground({ children }) {
  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.fullFill,
          {
            background: [
              'radial-gradient(ellipse at 30% 30%, rgba(255,180,60,0.18), transparent 60%)',
              'repeating-linear-gradient(45deg, rgba(255,255,255,0.02) 0 10px, transparent 10px 22px)',
              'linear-gradient(160deg, #4a3a24 0%, #241a10 100%)',
            ].join(', '),
          },
        ]}
      >
        {children}
      </View>
    );
  }

  // Native: SVG gradient + layered amber radial + diagonal stripe texture
  return (
    <View style={styles.fullFill}>
      {/* 1 — Base linear gradient via SVG */}
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={GRAD_TOP}    stopOpacity="1" />
            <Stop offset="1" stopColor={GRAD_BOTTOM} stopOpacity="1" />
          </LinearGradient>
          {/* Amber radial highlight at top-left */}
          <RadialGradient id="amber" cx="30%" cy="30%" r="60%" fx="30%" fy="30%">
            <Stop offset="0"   stopColor="#ffb43c" stopOpacity="0.18" />
            <Stop offset="1"   stopColor="#ffb43c" stopOpacity="0"    />
          </RadialGradient>
        </Defs>
        {/* Base gradient fill */}
        <Rect width="100%" height="100%" fill="url(#bg)" />
        {/* Amber bloom */}
        <Rect width="100%" height="100%" fill="url(#amber)" />
      </Svg>

      {/* 2 — Diagonal stripe texture (very faint) */}
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
      >
        <Defs>
          {/* 22px repeating diagonal stripe pattern */}
        </Defs>
        {/* Render 30+ diagonal stripe lines across the panel */}
        {Array.from({ length: 32 }).map((_, i) => {
          const step = 22; // 10px stripe + 12px gap
          const offset = i * step - 300;
          return (
            <Rect
              key={i}
              x={offset}
              y={-400}
              width={10}
              height={1600}
              fill="rgba(255,255,255,0.02)"
              transform="rotate(45, 0, 0)"
            />
          );
        })}
      </Svg>

      {children}
    </View>
  );
}

// ── Photo background (user-uploaded image) ───────────────────────────────────
function PhotoBackground({ uri, children }) {
  return (
    <ImageBackground
      source={{ uri }}
      style={styles.fullFill}
      imageStyle={styles.imageStyle}
      resizeMode="cover"
    >
      {/* Darken photo so tabs remain legible */}
      <View style={styles.photoOverlay} />
      {children}
    </ImageBackground>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function SideNav({
  activeTab,
  onTabChange,
  onPickImage,
  backgroundImage,
  statusText = 'Actif',
}) {
  const inner = (
    <View style={styles.panelInner}>
      {/* Vertical Tab Stack */}
      <View style={styles.stack}>
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              style={[
                styles.railTab,
                isActive ? styles.railTabActive : styles.railTabInactive,
              ]}
              onPress={() => onTabChange?.(tab.id)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={tab.icon}
                size={isActive ? sp(56) : sp(44)}
                color={isActive ? Colors.primary : '#ffffff'}
              />
              <Text
                style={[
                  styles.railTabLabel,
                  isActive ? styles.railTabLabelActive : styles.railTabLabelInactive,
                ]}
                numberOfLines={1}
              >
                {tab.shortLabel}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        {/* Live Status Pill */}
        <View style={styles.liveStatusPill}>
          <Text style={styles.liveLabel}>EN DIRECT</Text>
          <View style={styles.statusRight}>
            <View style={styles.glowDot} />
            <Text style={styles.statusText}>{statusText}</Text>
          </View>
        </View>

        {/* Changer Photo Button */}
        <TouchableOpacity
          style={styles.changePhotoBtn}
          onPress={onPickImage}
          activeOpacity={0.75}
        >
          <Ionicons name="camera-outline" size={sp(18)} color="#ffffff" />
          <Text style={styles.changePhotoText}>Changer photo</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.panelContainer}>
      {backgroundImage ? (
        <PhotoBackground uri={backgroundImage}>{inner}</PhotoBackground>
      ) : (
        <DefaultBackground>{inner}</DefaultBackground>
      )}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  panelContainer: {
    width: s(280),
    height: '100%',
    borderRadius: s(22),
    overflow: 'hidden',
    backgroundColor: GRAD_BOTTOM, // solid fallback during image load
  },
  fullFill: {
    width: '100%',
    height: '100%',
  },
  imageStyle: {
    borderRadius: s(22),
  },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 12, 5, 0.52)',
  },
  panelInner: {
    flex: 1,
    padding: sp(12),
    position: 'relative',
  },

  // ── Tab Stack ───────────────────────────────────────────────────────────────
  stack: {
    flex: 1,
    flexDirection: 'column',
    gap: sp(8),
    paddingBottom: sp(96),
  },
  railTab: {
    flex: 1,
    width: '100%',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: sp(4),
    paddingVertical: sp(8),
    paddingHorizontal: sp(6),
    borderRadius: sp(16),
  },
  railTabInactive: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  railTabActive: {
    backgroundColor: 'rgba(0, 255, 136, 0.14)',
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  railTabLabel: {
    fontFamily: FontFamily.bold,
    letterSpacing: 0.3,
  },
  railTabLabelInactive: {
    color: '#ffffff',
    fontSize: sp(17),
  },
  railTabLabelActive: {
    color: Colors.primary,
    fontSize: sp(20),
    fontWeight: '700',
  },

  // ── Footer ──────────────────────────────────────────────────────────────────
  footer: {
    position: 'absolute',
    bottom: sp(12),
    left: sp(12),
    right: sp(12),
    gap: sp(6),
  },
  liveStatusPill: {
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: sp(12),
    paddingVertical: sp(8),
    paddingHorizontal: sp(10),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveLabel: {
    fontSize: sp(11),
    letterSpacing: 0.5,
    color: 'rgba(255, 255, 255, 0.8)',
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
  },
  statusRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp(5),
  },
  glowDot: {
    width: sp(6),
    height: sp(6),
    borderRadius: sp(3),
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 6,
    elevation: 6,
  },
  statusText: {
    fontSize: sp(14),
    fontFamily: FontFamily.bold,
    fontWeight: '700',
    color: '#ffffff',
  },
  changePhotoBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    borderRadius: sp(12),
    paddingVertical: sp(7),
    paddingHorizontal: sp(10),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: sp(5),
  },
  changePhotoText: {
    fontSize: sp(14),
    fontFamily: FontFamily.bold,
    fontWeight: '700',
    color: '#ffffff',
  },
});
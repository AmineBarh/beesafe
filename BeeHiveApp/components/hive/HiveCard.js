import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { s } from '../../src/utils/scaling';
import ViewTransition from '../ui/ViewTransition';

import { Ionicons } from '@expo/vector-icons';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';

/**
 * Alert level config: maps backend alertLevel → visual style + French label.
 * Exported so callers can reference it without importing this whole component.
 */
export const ALERT_CONFIG = {
  normal: {
    badge: 'NORMAL',
    badgeBg: Colors.primary,
    badgeColor: Colors.onPrimary,
    btnBg: Colors.surfaceContainer,
    btnColor: Colors.onSurfaceVariant,
    btnLabel: 'Voir Analyses'
  },
  watch: {
    badge: 'SURVEILLER',
    badgeBg: Colors.surfaceContainerLow,
    badgeColor: Colors.secondary,
    btnBg: Colors.surfaceContainerLow,
    btnColor: Colors.secondary,
    btnLabel: 'Surveiller'
  },
  warning: {
    badge: 'ALERTE',
    badgeBg: 'rgba(255,145,0,0.1)',
    badgeColor: Colors.secondary,
    btnBg: Colors.btnDark,
    btnColor: Colors.onBtnDark,
    btnLabel: 'Inspecter Rapidement'
  },
  critical: {
    badge: 'CRITIQUE',
    badgeBg: Colors.errorContainer,
    badgeColor: Colors.error,
    btnBg: Colors.error,
    btnColor: Colors.surface,
    btnLabel: 'Inspecter Immédiatement'
  },
};

/**
 * HiveCard - one card in the ruche grid.
 * Replaces the 90-line inline `renderRuche` function in RuchesOverview.
 *
 * @param {object}   item        - Ruche overview item from API
 * @param {object}   [realTime]  - Live MQTT data for this node
 * @param {Function} onPress     - Navigates to detail screen
 */
export default function HiveCard({ item, realTime, onPress, onLongPress }) {
  // Resolve alert level - prefer MQTT real-time override
  let alertLevel = item.alertLevel || 'normal';
  const predVal = realTime?.prediction?.current ?? realTime?.prediction ?? item.prediction;
  if (predVal === 'Pre Swarm' || predVal === 'Pre-Swarm') alertLevel = alertLevel === 'critical' ? 'critical' : 'warning';
  if (predVal === 'Swarm') alertLevel = 'critical';

  const cfg = ALERT_CONFIG[alertLevel] || ALERT_CONFIG.normal;
  const isAlert = alertLevel !== 'normal';
  const isLive = realTime?.lastUpdated && (Date.now() - realTime.lastUpdated < 45000);

  const temp = realTime?.temperature?.current ?? item.temperature ?? '--';
  const weight = realTime?.weight?.current ?? item.weight ?? item.poids ?? '--';
  const humidity = realTime?.humidity?.current ?? item.humidity ?? '--';
  const activity = predVal ?? 'Active';
  const lastTs = realTime?.lastUpdated ?? (item.lastMeasurement ? new Date(item.lastMeasurement).getTime() : null);

  const [timeAgo, setTimeAgo] = React.useState('');

  React.useEffect(() => {
    const updateTime = () => {
      if (!lastTs) {
        setTimeAgo('');
        return;
      }
      const diff = Math.max(0, Math.floor((Date.now() - lastTs) / 1000));
      if (diff < 60) {
        setTimeAgo(`${diff}s`);
      } else if (diff < 300) {
        const mins = Math.floor(diff / 60);
        const secs = diff % 60;
        setTimeAgo(`${mins}m ${secs}s`);
      } else {
        setTimeAgo(`${Math.floor(diff / 60)}m`);
      }
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, [lastTs]);

  const METRICS = [
    { icon: 'thermometer-outline', label: 'TEMPÉRATURE', value: `${temp}°C` },
    { icon: 'water-outline', label: 'HUMIDITÉ', value: humidity !== '--' ? `${humidity}%` : '--' },
    { icon: 'scale-outline', label: 'POIDS TOTAL', value: typeof weight === 'number' ? `${weight.toFixed(1)}kg` : `${weight}kg` },
    { icon: 'flash-outline', label: 'ACTIVITÉ', value: String(activity) },
  ];

  return (
    <View style={styles.flexOp}>
      <TouchableOpacity
        style={[styles.card, isAlert && { borderColor: cfg.badgeColor, borderWidth: 1.5 }]}
        onPress={onPress}
        onLongPress={onLongPress}
        activeOpacity={0.8}
      >
        {/* Card header */}
        <View style={styles.cardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.zoneLabel}>ZONE {item.nom.split(' ')[1] || 'A-01'}</Text>
            {isLive && (
              <View style={styles.liveIndicator}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>LIVE</Text>
              </View>
            )}
            {timeAgo ? (
              <Text style={styles.timeAgoText}>{timeAgo}</Text>
            ) : null}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: cfg.badgeBg }]}>
            <Text style={[styles.statusBadgeText, { color: cfg.badgeColor }]}>{cfg.badge}</Text>
          </View>
        </View>

        <Text style={styles.hiveTitle}>{item.nom}</Text>

        {/* Alert reasons */}
        {item.alertReasons?.length > 0 && (
          <View style={[styles.alertBox, { backgroundColor: cfg.badgeBg }]}>
            {item.alertReasons.map((r, i) => (
              <Text key={i} style={[styles.alertReason, { color: cfg.badgeColor }]}>⚠ {r}</Text>
            ))}
          </View>
        )}

        {/* Metrics */}
        <View style={styles.metricsList}>
          {METRICS.map(({ icon, label, value }) => (
            <View key={label} style={styles.metricItem}>
              <View style={styles.metricLeft}>
                <Ionicons name={icon} size={20} color={Colors.onSurfaceVariant} />
                <View>
                  <Text style={styles.metricLabel}>{label}</Text>
                  <Text style={styles.metricValue}>{value}</Text>
                </View>
              </View>
              <View style={styles.metricIndicator} />
            </View>
          ))}
        </View>

        {/* CTA button (visual only, since whole card is clickable) */}
        <View style={[styles.actionBtn, { backgroundColor: cfg.btnBg }]}>
          <Text style={[styles.actionBtnText, { color: cfg.btnColor }]}>{cfg.btnLabel}</Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}


const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: s(Radius.lg),
    padding: s(Spacing.lg),
    flex: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(Spacing.sm),
  },
  zoneLabel: { fontSize: s(10), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant, letterSpacing: 0.5 },
  statusBadge: { paddingHorizontal: s(8), paddingVertical: s(3), borderRadius: s(Radius.sm) },
  statusBadgeText: { fontSize: s(9), fontFamily: FontFamily.bold },
  hiveTitle: { fontSize: s(24), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(Spacing.lg) },
  alertBox: { borderRadius: s(Radius.sm), padding: s(Spacing.sm), marginBottom: s(Spacing.sm) },
  alertReason: { fontSize: s(10), fontFamily: FontFamily.body },
  metricsList: { gap: s(Spacing.md), marginBottom: s(24) },
  metricItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metricLeft: { flexDirection: 'row', alignItems: 'center', gap: s(Spacing.sm) },
  metricLabel: { fontSize: s(8), fontFamily: FontFamily.bold, color: '#bbb', letterSpacing: 0.5 },
  metricValue: { fontSize: s(16), fontFamily: FontFamily.bold, color: Colors.onSurface },
  metricIndicator: { width: s(32), height: 2, backgroundColor: Colors.surfaceContainer, borderRadius: 1 },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    backgroundColor: Colors.surfaceContainerLow,
    paddingHorizontal: s(5),
    paddingVertical: s(2),
    borderRadius: s(Radius.sm),
  },
  liveDot: { width: s(4), height: s(4), borderRadius: s(2), backgroundColor: Colors.success },
  liveText: { fontSize: s(7), fontFamily: FontFamily.bold, color: Colors.success },
  timeAgoText: { fontSize: s(9), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginLeft: s(4) },
  actionBtn: {
    height: s(48),
    borderRadius: s(Radius.md),
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: s(44),
  },
  actionBtnText: { fontFamily: FontFamily.bold, fontSize: s(13) },
  flexOp: { flex: 1 },
});


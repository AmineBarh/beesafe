import React, { useState, useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { getApiURL } from '../src/api';

import { s } from '../src/utils/scaling';

const formatRecolteDate = (dateStr) => {
  if (!dateStr) return 'Aucune';
  if (dateStr.includes('/')) return dateStr;
  const d = new Date(dateStr);
  return isNaN(d) ? dateStr : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
};

/**
 * ProductionCard - aggregated production stats for the selected rucher.
 * Extracted from RuchesOverview; manages its own data-fetching state.
 *
 * @param {string|null} rucherId  - The active rucher's _id (or null)
 */
export default function ProductionCard({ rucherId }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!rucherId) { setStats(null); return; }
    let isMounted = true;
    const fetchStats = async () => {
      setLoading(true);
      try {
        const res = await fetch(`${getApiURL()}/ruchers/${rucherId}/stats`);
        if (res.ok && isMounted) setStats(await res.json());
      } catch (err) {
        console.error('Stats fetch error:', err);
      }
      if (isMounted) setLoading(false);
    };
    fetchStats();
    return () => { isMounted = false; };
  }, [rucherId]);

  const calmePct = stats?.comportement?.pct ?? 0;
  const barColor = calmePct >= 70 ? Colors.success : calmePct >= 40 ? Colors.secondary : Colors.error;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Résumé de Production</Text>
        <Ionicons name="layers-outline" size={24} color="rgba(255,255,255,0.2)" />
      </View>

      {loading ? (
        <ActivityIndicator color={Colors.onPrimary} style={{ marginVertical: 40 }} />
      ) : !stats ? (
        <Text style={styles.emptyText}>
          Sélectionnez un rucher pour afficher les statistiques de production.
        </Text>
      ) : (
        <>
          <Text style={styles.emptyText}>
            Données agrégées à partir des dernières inspections de chaque ruche du site.
          </Text>

          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Rendement Total en Miel</Text>
            <Text style={styles.statValue}>
              {stats.totalCadresHausse} cadre{stats.totalCadresHausse !== 1 ? 's' : ''} de hausse
            </Text>
          </View>

          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Dernière Récolte</Text>
            <Text style={styles.statValue}>{formatRecolteDate(stats.derniereRecolte)}</Text>
          </View>

          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Comportement des Colonies</Text>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Text style={styles.statValue}>{calmePct}% Calme</Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${calmePct}%`, backgroundColor: barColor }]} />
              </View>
            </View>
          </View>

          <View style={[styles.statItem, { borderTopWidth: 0 }]}>
            <Text style={styles.footnote}>
              {stats.comportement?.calme ?? 0}/{stats.comportement?.total ?? 0} colonies calmes
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.brandForest,
    borderRadius: s(Radius.lg),
    padding: s(24),
    minHeight: s(380),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(Spacing.md),
  },
  title: { fontSize: s(20), fontFamily: FontFamily.bold, color: Colors.primary, maxWidth: '80%' },
  emptyText: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: 'rgba(255,255,255,0.85)',
    lineHeight: s(20),
    marginBottom: s(Spacing.xl),
  },
  statItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: s(Spacing.md),
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  statLabel: { fontSize: s(13), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.9)' },
  statValue: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.surface },
  barTrack: { width: s(80), height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  barFill: { height: 4, borderRadius: 2 },
  footnote: { fontSize: s(10), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.6)' },
});

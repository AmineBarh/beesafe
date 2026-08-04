import React, { useState, useEffect, useCallback, useRef, memo } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet,
  Alert, Platform, RefreshControl, Animated,
  StatusBar as RNStatusBar, useWindowDimensions,
  LayoutAnimation, UIManager
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';

import { s } from '../src/utils/scaling';
import { apiFetch, getCurrentIP, resetServer, logoutAndReset } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import ApiaryMap from '../components/map/ApiaryMap';
import ScreenHeader, { Wordmark } from '../components/ScreenHeader';

// ── Constants ─────────────────────────────────────────────────────────────────

const NUM_COLUMNS = 2;
const SKELETON_COUNT = 4;

const MONTHS_FR = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

// ── Helpers ───────────────────────────────────────────────────────────────────

const formatSince = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return `Depuis ${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
};

const getAlertCount = (rucher) => {
  if (typeof rucher.alertCount === 'number') return rucher.alertCount;
  if (Array.isArray(rucher.ruches)) {
    return rucher.ruches.filter(
      (r) => r.comportement === 'Agressive',
    ).length;
  }
  return 0;
};

const getHivesCount = (rucher) =>
  rucher.hivesCount ?? rucher.ruches?.length ?? 0;

const getStatusColor = (alerts, hives) => {
  if (hives === 0) return Colors.primary;
  if (alerts >= 3) return Colors.error;
  if (alerts > 0) return Colors.secondary; // amber/orange from theme
  return Colors.primary;
};



// ── Skeleton Card ─────────────────────────────────────────────────────────────

// Module-scoped so its identity is stable — the shimmer animation re-renders the
// skeleton each frame (color interpolation can't use the native driver), and an
// inline component would remount on every one of those frames.
const SkeletonBar = ({ bg, width, height, mt }) => (
  <Animated.View
    style={{
      width,
      height,
      borderRadius: Radius.sm,
      backgroundColor: bg,
      marginTop: mt || 0,
    }}
  />
);

function SkeletonCard() {
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, {
          toValue: 1,
          duration: 800,
          useNativeDriver: false,
        }),
        Animated.timing(shimmer, {
          toValue: 0,
          duration: 800,
          useNativeDriver: false,
        }),
      ]),
    ).start();
  }, [shimmer]);

  const bg = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [Colors.surfaceContainerLow, Colors.surfaceContainer],
  });

  return (
    <View style={[styles.card, { height: s(186) }]}>
      <SkeletonBar bg={bg} width="55%" height={22} />
      <SkeletonBar bg={bg} width="40%" height={14} mt={Spacing.sm} />
      <SkeletonBar bg={bg} width="75%" height={20} mt={Spacing.md} />
      <SkeletonBar bg={bg} width="30%" height={13} mt={Spacing.sm} />
      <View
        style={[
          styles.statusStrip,
          { backgroundColor: Colors.surfaceContainer },
        ]}
      />
    </View>
  );
}

// ── Empty State ───────────────────────────────────────────────────────────────

function EmptyState({ onCreatePress }) {
  return (
    <View style={styles.emptyContainer}>
      <View style={styles.emptyIconWrap}>
        <Feather name="hexagon" size={64} color={Colors.surfaceContainer} />
      </View>
      <Text style={styles.emptyTitle}>Aucun rucher pour l'instant</Text>
      <Text style={styles.emptySubtitle}>
        Créez votre premier rucher pour commencer
      </Text>
      <TouchableOpacity
        style={styles.ctaButton}
        activeOpacity={0.8}
        onPress={onCreatePress}
      >
        <Feather name="plus" size={20} color={Colors.onPrimary} />
        <Text style={styles.ctaText}>Créer un rucher</Text>
      </TouchableOpacity>
    </View>
  );
}

// ── Apiary Card ───────────────────────────────────────────────────────────────

const ApiaryCard = memo(function ApiaryCard({ rucher, onPress, onLongPress }) {
  const hives = getHivesCount(rucher);
  const alerts = getAlertCount(rucher);
  const statusColor = getStatusColor(alerts, hives);
  const since = formatSince(rucher.createdAt || rucher.dateCreation);
  const location =
    rucher.localisation?.adresse || rucher.lieu || 'Emplacement inconnu';

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={500}
    >
      {/* Name */}
      <Text style={styles.cardName} numberOfLines={1}>
        {rucher.nom}
      </Text>

      {/* Location */}
      <View style={styles.cardLocationRow}>
        <Feather
          name="map-pin"
          size={14}
          color={Colors.onSurfaceVariant}
        />
        <Text style={styles.cardLocation} numberOfLines={1}>
          {location}
        </Text>
      </View>

      {/* Metrics */}
      <View style={styles.cardMetrics}>
        <View style={styles.metricChip}>
          <Feather name="box" size={15} color={Colors.brandForest} />
          <Text style={styles.metricValue}>{hives}</Text>
          <Text style={styles.metricLabel}>ruches</Text>
        </View>

        <View style={styles.metricChip}>
          <Feather
            name="bell"
            size={15}
            color={alerts > 0 ? Colors.error : Colors.onSurfaceVariant}
          />
          <Text
            style={[
              styles.metricValue,
              alerts > 0 && { color: Colors.error },
            ]}
          >
            {alerts}
          </Text>
          <Text
            style={[
              styles.metricLabel,
              alerts > 0 && { color: Colors.error },
            ]}
          >
            {alerts === 1 ? 'alerte' : 'alertes'}
          </Text>
        </View>
      </View>

      {/* Since date */}
      {since ? <Text style={styles.cardSince}>{since}</Text> : null}

      {/* Status strip */}
      <View style={[styles.statusStrip, { backgroundColor: statusColor }]} />
    </TouchableOpacity>
  );
});

// ── Main Screen ───────────────────────────────────────────────────────────────

export default function RucherListScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';

  const CARD_INNER_HEIGHT = s(186);
  const CARD_MARGIN_BOTTOM = s(Spacing.md);
  const ITEM_HEIGHT = CARD_INNER_HEIGHT + CARD_MARGIN_BOTTOM;

  const [ruchers, setRuchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

  // ── Server Reset ──────────────────────────────────────────────────────────

  const handleSwitchServer = () => {
    const msg = 'Voulez-vous changer de serveur ? Votre session restera active.';
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        resetServer();
      }
    } else {
      Alert.alert('Changer de serveur', msg, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Changer', onPress: () => resetServer() },
      ]);
    }
  };

  const handleLogout = () => {
    const msg = 'Voulez-vous vous déconnecter ?';
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        logoutAndReset();
      }
    } else {
      Alert.alert('Déconnexion', msg, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Se déconnecter', style: 'destructive', onPress: () => logoutAndReset() },
      ]);
    }
  };

  // ── Data fetching ─────────────────────────────────────────────────────────

  const fetchRuchers = useCallback(async () => {
    try {
      const res = await apiFetch('/ruchers');
      if (!res.ok) throw new Error('Erreur serveur');
      const data = await res.json();
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setRuchers(data);
    } catch (err) {
      const currentIp = getCurrentIP();
      const msg = `Impossible de charger les ruchers.\n\nServeur tenté: ${currentIp}\nErreur: ${err.message}`;

      if (Platform.OS === 'web') {
        if (window.confirm(`${msg}\n\nVoulez-vous changer de réseau ?`)) {
          resetServer();
        }
      } else {
        Alert.alert(
          'Erreur de connexion',
          msg,
          [
            { text: 'Réessayer', onPress: fetchRuchers },
            { text: 'Changer de réseau', style: 'destructive', onPress: () => resetServer() }
          ]
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRuchers();
    const unsub = navigation.addListener('focus', fetchRuchers);
    return unsub;
  }, [navigation, fetchRuchers]);

  // ── Delete ────────────────────────────────────────────────────────────────

  const confirmDelete = useCallback(
    (rucher) => {
      const msg = `Voulez-vous vraiment supprimer "${rucher.nom}" ?\n\nCette action supprimera toutes les ruches et inspections associées.`;

      const executeDelete = async () => {
        // Optimistic removal
        setRuchers((prev) => prev.filter((r) => r._id !== rucher._id));
        try {
          const res = await apiFetch(`/ruchers/${rucher._id}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            // Rollback on failure
            fetchRuchers();
            Alert.alert('Erreur', 'Impossible de supprimer le rucher');
          }
        } catch {
          fetchRuchers();
          Alert.alert('Erreur', 'Une erreur réseau est survenue');
        }
      };

      if (Platform.OS === 'web') {
        if (window.confirm(msg)) executeDelete();
      } else {
        Alert.alert('Supprimer le rucher', msg, [
          { text: 'Annuler', style: 'cancel' },
          { text: 'Supprimer', style: 'destructive', onPress: executeDelete },
        ]);
      }
    },
    [fetchRuchers],
  );

  // ── Render helpers ────────────────────────────────────────────────────────

  const renderCard = useCallback(
    ({ item }) => (
      <ApiaryCard
        rucher={item}
        onPress={() =>
          navigation.navigate('Overview', {
            rucherId: item._id,
            nom: item.nom,
          })
        }
        onLongPress={() => confirmDelete(item)}
      />
    ),
    [navigation, confirmDelete],
  );

  const keyExtractor = useCallback((item) => item._id, []);

  const getItemLayout = useCallback(
    (_, index) => ({
      length: ITEM_HEIGHT,
      offset: ITEM_HEIGHT * Math.floor(index / NUM_COLUMNS),
      index,
    }),
    [],
  );

  // ── Early return ──────────────────────────────────────────────────────────

  if (!fontsLoaded) return null;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.root}>
      {/* Full-width header spans the whole screen, above the split panels */}
      <View style={{
        paddingTop: isWeb ? 0 : insets.top,
        paddingLeft: isWeb ? 0 : insets.left,
        paddingRight: isWeb ? 0 : insets.right,
      }}>
        <ScreenHeader
          left={<Wordmark />}
          actions={[
            { kind: 'icon', icon: 'swap-horizontal', onPress: handleSwitchServer, a11y: 'Changer de serveur' },
            { kind: 'chip', icon: 'people-outline', label: 'Apiculteurs', onPress: () => navigation.navigate('ApiculteurList') },
            { kind: 'cta', icon: 'plus', label: 'Nouveau rucher', onPress: () => navigation.navigate('RucherForm') },
          ]}
        />
      </View>

      <View style={[
        styles.splitContainer,
        {
          paddingLeft: isWeb ? 0 : insets.left,
          paddingRight: isWeb ? 0 : insets.right,
          paddingBottom: isWeb ? 0 : insets.bottom,
        }
      ]}>
        {/* ── Left Panel: Decorative terrain ─────────────────────────────── */}
        <View style={styles.leftPanel}>
          <ApiaryMap
            apiaries={ruchers}
            onSelectApiary={(apiary) =>
              navigation.navigate('Overview', {
                rucherId: apiary._id,
                nom: apiary.nom,
              })
            }
            selectedId={null}
          />
        </View>

        {/* ── Right Panel: Content ───────────────────────────────────────── */}
        <View style={styles.rightPanel}>

          {/* Card list */}
          {loading ? (
            <View style={styles.skeletonGrid}>
              {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
                <View key={`sk-${i}`} style={styles.cardWrapper}>
                  <SkeletonCard />
                </View>
              ))}
            </View>
          ) : ruchers.length === 0 ? (
            <EmptyState
              onCreatePress={() => navigation.navigate('RucherForm')}
            />
          ) : (
            <FlatList
              data={ruchers}
              renderItem={renderCard}
              keyExtractor={keyExtractor}
              numColumns={NUM_COLUMNS}
              getItemLayout={getItemLayout}
              contentContainerStyle={styles.listContent}
              columnWrapperStyle={styles.listRow}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    fetchRuchers();
                  }}
                  tintColor={Colors.brandForest}
                  colors={[Colors.brandForest]}
                />
              }
            />
          )}
        </View>
      </View>

      {/* Floating disconnect button — bottom right */}
      <TouchableOpacity
        style={[styles.logoutFab, { bottom: insets.bottom + s(20) }]}
        activeOpacity={0.85}
        onPress={handleLogout}
        accessibilityLabel="Se déconnecter"
      >
        <Ionicons name="log-out-outline" size={22} color={Colors.error} />
      </TouchableOpacity>
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  splitContainer: {
    flex: 1,
    flexDirection: 'row',
  },

  /* ── Left Panel ──────────────────────────────────────────────────────────── */

  leftPanel: {
    width: '35%',
    overflow: 'hidden',
    borderRadius: Radius.lg,
    margin: s(Spacing.md),
  },

  /* ── Right Panel ─────────────────────────────────────────────────────────── */

  rightPanel: {
    flex: 1,
    paddingHorizontal: s(Spacing.lg),
    paddingTop: s(Spacing.lg),
  },

  /* Top row */
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(Spacing.lg),
    minHeight: s(56),
  },
  wordmark: {
    fontSize: s(24),
    fontFamily: FontFamily.bold,
    color: Colors.primary,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(Spacing.sm),
  },
  serverBtn: {
    width: s(56),
    height: s(56),
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutFab: {
    position: 'absolute',
    right: s(20),
    width: s(52),
    height: s(52),
    borderRadius: s(26),
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 10,
  },
  apiculteurBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    height: s(56),
    paddingHorizontal: s(Spacing.md),
    borderRadius: Radius.full,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  apiculteurBtnText: {
    fontSize: s(14),
    fontFamily: FontFamily.bold,
    color: Colors.primary,
  },

  /* CTA Button (shared by top row & empty state) */
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(Spacing.sm),
    backgroundColor: Colors.primary,
    height: s(56),
    paddingHorizontal: s(Spacing.lg),
    borderRadius: Radius.full,
    minWidth: s(180),
  },
  ctaText: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },

  /* ── Card List ───────────────────────────────────────────────────────────── */

  listContent: {
    paddingBottom: s(Spacing.xl),
  },
  listRow: {
    gap: s(Spacing.md),
  },

  /* Skeleton grid (mirrors FlatList 2-col layout) */
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: s(Spacing.md),
  },
  cardWrapper: {
    flex: 1,
    minWidth: '45%',
    maxWidth: '49%',
  },

  /* ── Apiary Card ─────────────────────────────────────────────────────────── */

  card: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: s(Radius.lg),
    padding: s(18),
    marginBottom: s(Spacing.md),
    overflow: 'hidden',
  },

  cardName: {
    fontSize: s(20),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    marginBottom: s(Spacing.xs),
  },
  cardLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    marginBottom: s(Spacing.md),
  },
  cardLocation: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    flex: 1,
  },

  /* Metrics row */
  cardMetrics: {
    flexDirection: 'row',
    gap: s(Spacing.lg),
    marginBottom: s(Spacing.sm),
  },
  metricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    minHeight: s(22),
  },
  metricValue: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  metricLabel: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },

  /* Date */
  cardSince: {
    fontSize: s(12),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },

  /* Bottom status strip */
  statusStrip: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: s(5),
    borderBottomLeftRadius: s(Radius.lg),
    borderBottomRightRadius: s(Radius.lg),
  },

  /* ── Empty State ─────────────────────────────────────────────────────────── */

  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: s(80),
  },
  emptyIconWrap: {
    width: s(100),
    height: s(100),
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(Spacing.lg),
  },
  emptyTitle: {
    fontSize: s(18),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    marginBottom: s(Spacing.sm),
  },
  emptySubtitle: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    maxWidth: s(260),
    marginBottom: s(Spacing.xl),
  },
});


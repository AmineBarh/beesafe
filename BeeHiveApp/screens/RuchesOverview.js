/**
 * RuchesOverview - main apiary dashboard (landscape tablet).
 *
 * Layout: top summary band → apiary selector → left illustration panel +
 * right hive grid with WeatherCard / ProductionCard footer.
 *
 * All colors, fonts, spacing, and radii sourced from src/theme.js.
 */
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  memo,
} from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Platform,
  Animated,
  Image,
  StatusBar as RNStatusBar,
  Dimensions
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';

import { s } from '../src/utils/scaling';
import { apiFetch } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { useHiveStream } from '../context/MqttContext';

// ── Existing components (do NOT recreate) ─────────────────────────────────────
import HiveCard from '../components/hive/HiveCard';
import WeatherCard from '../components/dashboard/WeatherCard';
import ProductionCard from '../components/dashboard/ProductionCard';
import RucheFormModal from '../components/hive/RucheFormModal';
import ApiaryMap from '../components/map/ApiaryMap';

const STATUSBAR_HEIGHT = Platform.OS === 'android' ? (RNStatusBar.currentHeight || 24) : 0;

// ── Constants ─────────────────────────────────────────────────────────────────

const NUM_COLUMNS = 3;
const CARD_HEIGHT = s(340);
const CARD_GAP = s(Spacing.md);
const ITEM_HEIGHT = CARD_HEIGHT + CARD_GAP;
const SKELETON_COUNT = 6;
const SUMMARY_BAND_HEIGHT = s(64) + STATUSBAR_HEIGHT;
const SELECTOR_HEIGHT = s(48);
const BORDER_TINT = '#f0ede8';

// ── Memoised HiveCard wrapper ─────────────────────────────────────────────────

const MemoHiveCard = memo(HiveCard);

// ── Skeleton Card ─────────────────────────────────────────────────────────────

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

  const Bar = ({ width, height, mt }) => (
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

  return (
    <View style={styles.skeletonCard}>
      <View style={styles.skeletonHeader}>
        <Bar width="40%" height={12} />
        <Bar width="22%" height={18} />
      </View>
      <Bar width="65%" height={26} mt={Spacing.sm} />
      <Bar width="90%" height={16} mt={Spacing.lg} />
      <Bar width="90%" height={16} mt={Spacing.sm} />
      <Bar width="90%" height={16} mt={Spacing.sm} />
      <Bar width="90%" height={16} mt={Spacing.sm} />
      <Bar width="100%" height={48} mt={Spacing.lg} />
    </View>
  );
}



// ── Empty State ───────────────────────────────────────────────────────────────

function EmptyState({ onAdd }) {
  return (
    <View style={styles.emptyContainer}>
      <View style={styles.emptyIconWrap}>
        <Feather name="hexagon" size={64} color={Colors.surfaceContainer} />
      </View>
      <Text style={styles.emptyTitle}>Aucune ruche dans ce rucher</Text>
      <TouchableOpacity style={styles.ctaBtn} activeOpacity={0.8} onPress={onAdd}>
        <Feather name="plus" size={20} color={Colors.onPrimary} />
        <Text style={styles.ctaText}>Ajouter une ruche</Text>
      </TouchableOpacity>
    </View>
  );
}

// ── List Footer (Weather + Production) ────────────────────────────────────────

function ListFooter({ selectedRucher, rucherId, fallbackLocation }) {
  return (
    <View style={styles.footerSection}>
      <WeatherCard
        selectedRucher={selectedRucher}
        fallbackLocation={fallbackLocation}
      />
      <View style={{ height: Spacing.lg }} />
      <ProductionCard rucherId={rucherId} />
      <View style={{ height: 100 }} />
    </View>
  );
}

// ── Main Screen ───────────────────────────────────────────────────────────────

export default function RuchesOverview({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const incomingRucherId = route?.params?.rucherId || null;

  const [ruches, setRuches] = useState([]);
  const [ruchers, setRuchers] = useState([]);
  const [selectedRucherId, setSelectedRucherId] = useState(incomingRucherId);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [lastUpdate, setLastUpdate] = useState(new Date());

  const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });
  const { hiveData } = useHiveStream();

  // ── Data fetching ─────────────────────────────────────────────────────────

  const fetchData = useCallback(async () => {
    try {
      const [ruRes, roRes] = await Promise.all([
        apiFetch('/ruches/overview'),
        apiFetch('/ruchers'),
      ]);
      if (!ruRes.ok || !roRes.ok) {
        setLoading(false);
        return;
      }
      const ruData = await ruRes.json();
      const roData = await roRes.json();
      setRuches(ruData);
      setRuchers(roData);
      if (incomingRucherId && !selectedRucherId) {
        setSelectedRucherId(incomingRucherId);
      }
    } catch (err) {
      console.error('RuchesOverview fetchData:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLastUpdate(new Date());
    }
  }, [incomingRucherId, selectedRucherId]);

  useEffect(() => {
    fetchData();
    const unsub = navigation.addListener('focus', fetchData);

    // Auto-refresh every 30 seconds
    const interval = setInterval(() => {
      fetchData();
    }, 30000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [navigation, fetchData]);

  // ── Derived state (memoised) ──────────────────────────────────────────────

  const filteredRuches = useMemo(() => {
    if (!selectedRucherId) return ruches;
    return ruches.filter((r) => {
      const rid = typeof r.rucherId === 'object' ? r.rucherId?._id : r.rucherId;
      return rid === selectedRucherId;
    });
  }, [ruches, selectedRucherId]);

  const selectedRucher = useMemo(
    () =>
      selectedRucherId
        ? ruchers.find((r) => r._id === selectedRucherId)
        : ruchers[0],
    [ruchers, selectedRucherId],
  );

  const selectedLocation =
    selectedRucher?.localisation?.adresse ||
    selectedRucher?.nom ||
    'Tous les ruchers';

  const totalHives = filteredRuches.length;

  // ── Add hive handler ──────────────────────────────────────────────────────

  const handleCreateRuche = useCallback(
    async (formData) => {
      try {
        const res = await apiFetch('/ruches', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(formData),
        });
        if (res.ok) {
          setShowAddModal(false);
          // Re-fetch to get the updated list
          const ruRes = await apiFetch('/ruches/overview');
          if (ruRes.ok) {
            const data = await ruRes.json();
            setRuches(data);
          }
        }
      } catch (err) {
        console.error('Create ruche error:', err);
      }
    },
    [],
  );

  const handleDeleteRuche = useCallback((rucheId, rucheName) => {
    Alert.alert(
      'Supprimer la ruche',
      `Êtes-vous sûr de vouloir supprimer la ruche "${rucheName}" ? Cette action est irréversible.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await apiFetch(`/ruches/${rucheId}`, {
                method: 'DELETE',
              });
              if (!res.ok) throw new Error('Erreur lors de la suppression');
              fetchData(); // Refresh list
            } catch (err) {
              Alert.alert('Erreur', err.message);
            }
          }
        }
      ]
    );
  }, [fetchData]);

  // ── Filter handler ────────────────────────────────────────────────────────

  const handleFilter = useCallback((id) => {
    setSelectedRucherId(id);
  }, []);

  // ── FlatList callbacks ────────────────────────────────────────────────────

  const renderHiveCard = useCallback(
    ({ item }) => (
      <View style={styles.hiveCardWrapper}>
        <MemoHiveCard
          item={item}
          realTime={hiveData[item.nodeId?.toString()]}
          onPress={() =>
            navigation.navigate('DetailsRuche', { rucheId: item._id, ruche: item })
          }
          onLongPress={() => handleDeleteRuche(item._id, item.nom)}
        />
      </View>
    ),
    [hiveData, navigation, handleDeleteRuche],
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

  const listFooter = useMemo(
    () => (
      <ListFooter
        selectedRucher={selectedRucher}
        rucherId={selectedRucherId || incomingRucherId}
        fallbackLocation={selectedLocation}
      />
    ),
    [selectedRucher, selectedRucherId, incomingRucherId, selectedLocation],
  );

  // ── Early return ──────────────────────────────────────────────────────────

  if (!fontsLoaded) return null;

  // ── Skeleton grid ─────────────────────────────────────────────────────────

  const renderSkeletons = () => (
    <View style={styles.skeletonGrid}>
      {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
        <View key={`sk-${i}`} style={styles.hiveCardWrapper}>
          <SkeletonCard />
        </View>
      ))}
    </View>
  );

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={[styles.root, {
      paddingTop: Platform.OS === 'web' ? 0 : insets.top,
      paddingLeft: Platform.OS === 'web' ? 0 : insets.left,
      paddingRight: Platform.OS === 'web' ? 0 : insets.right,
      paddingBottom: Platform.OS === 'web' ? 0 : insets.bottom,
    }]}>
      {/* ── TOP SUMMARY BAND ─────────────────────────────────────────────── */}
      <View style={styles.summaryBand}>
        {/* Back button */}
        <TouchableOpacity
          style={styles.backBtn}
          activeOpacity={0.7}
          onPress={() => navigation.goBack()}
        >
          <Feather name="chevron-left" size={24} color={Colors.onSurface} />
          <Text style={styles.backText}>Ruchers</Text>
        </TouchableOpacity>

        {/* Apiary name */}
        <Text style={styles.apiaryName} numberOfLines={1}>
          {selectedRucher?.nom || 'Tous les ruchers'}
        </Text>

        {/* Spacer */}
        <View style={{ flex: 1 }} />

        {/* Add hive button */}
        <TouchableOpacity
          style={styles.addBtn}
          activeOpacity={0.7}
          onPress={() => setShowAddModal(true)}
        >
          <Feather name="plus" size={18} color={Colors.onSurface} />
        </TouchableOpacity>

        {/* Hive count badge */}
        <View style={styles.hiveBadge}>
          <Feather name="box" size={16} color={Colors.brandForest} />
          <Text style={styles.hiveBadgeNumber}>{totalHives}</Text>
          <Text style={styles.hiveBadgeLabel}>ruches</Text>
        </View>
      </View>

      {/* ── APIARY SELECTOR ──────────────────────────────────────────────── */}
      {!incomingRucherId && (
        <View style={styles.selectorBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.selectorScroll}
          >
            <TouchableOpacity
              style={[
                styles.selectorPill,
                !selectedRucherId && styles.selectorPillActive,
              ]}
              activeOpacity={0.8}
              onPress={() => handleFilter(null)}
            >
              <Text
                style={[
                  styles.selectorPillText,
                  !selectedRucherId && styles.selectorPillTextActive,
                ]}
              >
                Tous
              </Text>
            </TouchableOpacity>
            {ruchers.map((r) => (
              <TouchableOpacity
                key={r._id}
                style={[
                  styles.selectorPill,
                  selectedRucherId === r._id && styles.selectorPillActive,
                ]}
                activeOpacity={0.8}
                onPress={() => handleFilter(r._id)}
              >
                <Text
                  style={[
                    styles.selectorPillText,
                    selectedRucherId === r._id &&
                    styles.selectorPillTextActive,
                  ]}
                >
                  {r.nom}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* ── MAIN CONTENT (left panel + grid) ─────────────────────────────── */}
      <View style={styles.mainContent}>
        {/* Left map panel */}
        <View style={styles.leftPanel}>
          <ApiaryMap
            apiaries={ruchers}
            hives={ruches}
            onSelectApiary={(apiary) => setSelectedRucherId(apiary._id)}
            selectedId={selectedRucherId}
          />
        </View>

        {/* Right hive grid */}
        <View style={styles.rightPanel}>
          {loading ? (
            <ScrollView contentContainerStyle={styles.gridPadding}>
              {renderSkeletons()}
            </ScrollView>
          ) : filteredRuches.length === 0 ? (
            <EmptyState onAdd={() => setShowAddModal(true)} />
          ) : (
            <FlatList
              data={filteredRuches}
              renderItem={renderHiveCard}
              keyExtractor={keyExtractor}
              numColumns={NUM_COLUMNS}
              getItemLayout={getItemLayout}
              columnWrapperStyle={styles.gridRow}
              contentContainerStyle={styles.gridPadding}
              showsVerticalScrollIndicator={false}
              ListFooterComponent={listFooter}
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchData();
              }}
            />
          )}
        </View>
      </View>



      {/* ── Add Hive Modal ───────────────────────────────────────────────── */}
      <RucheFormModal
        visible={showAddModal}
        ruchers={ruchers}
        presetRucherId={selectedRucherId || incomingRucherId}
        onSave={handleCreateRuche}
        onCancel={() => setShowAddModal(false)}
      />
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  /* ── Summary Band ────────────────────────────────────────────────────────── */

  summaryBand: {
    height: SUMMARY_BAND_HEIGHT,
    paddingTop: STATUSBAR_HEIGHT,
    backgroundColor: Colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(Spacing.lg),
    borderBottomWidth: 1,
    borderBottomColor: BORDER_TINT,
    gap: s(Spacing.md),
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: s(48),
    minHeight: s(48),
    gap: s(Spacing.xs),
  },
  backText: {
    fontSize: s(15),
    fontFamily: FontFamily.body,
    color: Colors.onSurface,
  },
  apiaryName: {
    fontSize: s(24),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    maxWidth: s(280),
  },
  addBtn: {
    width: s(48),
    height: s(48),
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    backgroundColor: Colors.surfaceContainerLow,
    paddingHorizontal: s(Spacing.md),
    paddingVertical: s(8),
    borderRadius: Radius.full,
    minHeight: s(40),
  },
  hiveBadgeNumber: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  hiveBadgeLabel: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    marginLeft: s(Spacing.md),
  },
  timeText: {
    fontSize: s(12),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },

  /* ── Apiary Selector ─────────────────────────────────────────────────────── */

  selectorBar: {
    height: SELECTOR_HEIGHT,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    paddingLeft: s(Spacing.lg),
  },
  selectorScroll: {
    gap: s(Spacing.sm),
    alignItems: 'center',
    paddingRight: s(Spacing.lg),
  },
  selectorPill: {
    backgroundColor: BORDER_TINT,
    paddingHorizontal: s(18),
    paddingVertical: s(8),
    borderRadius: Radius.full,
    minHeight: s(36),
    justifyContent: 'center',
  },
  selectorPillActive: {
    backgroundColor: Colors.primary,
  },
  selectorPillText: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },
  selectorPillTextActive: {
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },

  /* ── Main Content ────────────────────────────────────────────────────────── */

  mainContent: {
    flex: 1,
    flexDirection: 'row',
  },

  /* ── Left Panel ──────────────────────────────────────────────────────────── */

  leftPanel: {
    width: '28%',
    overflow: 'hidden',
    borderRadius: Radius.lg,
    margin: s(Spacing.md),
  },

  /* ── Right Panel (hive grid) ─────────────────────────────────────────────── */

  rightPanel: {
    flex: 1,
  },
  gridPadding: {
    padding: s(Spacing.lg),
    paddingBottom: s(100),
  },
  gridRow: {
    gap: CARD_GAP,
    marginBottom: CARD_GAP,
  },
  hiveCardWrapper: {
    flex: 1,
  },

  /* ── Skeleton ────────────────────────────────────────────────────────────── */

  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: CARD_GAP,
  },
  skeletonCard: {
    flex: 1,
    minWidth: '30%',
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: s(Spacing.lg),
    height: CARD_HEIGHT,
  },
  skeletonHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  /* ── Empty State ─────────────────────────────────────────────────────────── */

  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: s(60),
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
    fontSize: s(16),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
    marginBottom: s(Spacing.lg),
  },

  /* ── CTA button (shared) ─────────────────────────────────────────────────── */

  ctaBtn: {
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

  /* ── Footer Section ──────────────────────────────────────────────────────── */

  footerSection: {
    marginTop: s(Spacing.lg),
  },

  /* ── FAB ──────────────────────────────────────────────────────────────────── */

  fab: {
    position: 'absolute',
    bottom: s(24),
    right: s(24),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(Spacing.sm),
    backgroundColor: Colors.primary,
    height: s(56),
    paddingHorizontal: s(Spacing.lg),
    borderRadius: Radius.full,
    minWidth: s(200),
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  fabText: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },
});
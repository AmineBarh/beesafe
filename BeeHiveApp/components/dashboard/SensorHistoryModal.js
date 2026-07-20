/**
 * SensorHistoryModal
 *
 * Premium bottom-sheet modal with:
 *  • Dark-themed header with large value display
 *  • Day / Week / Month / All time-filter pills
 *  • Interactive chart with touch crosshair + tooltip
 *  • Tappable list rows with colored accent indicators
 *  • Min / Max / Avg stats band
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    FlatList,
    StyleSheet,
    Dimensions,
    ActivityIndicator,
    Animated,
    PanResponder,
    Platform,
    StatusBar as RNStatusBar,
} from 'react-native';
import Svg, { Path, Line, Circle, Rect, G, Text as SvgText, Defs, LinearGradient, Stop } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { apiFetch } from '../../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';
import { s } from '../../src/utils/scaling';

const { width: SW, height: SH } = Dimensions.get('window');

// ── Time filter config ────────────────────────────────────────────────────────

const FILTERS = [
    { key: 'day', label: 'Today', ms: 24 * 60 * 60 * 1000 },
    { key: 'week', label: '7 Days', ms: 7 * 24 * 60 * 60 * 1000 },
    { key: 'month', label: '30 Days', ms: 30 * 24 * 60 * 60 * 1000 },
    { key: 'all', label: 'All', ms: null },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (ts) => {
    const d = new Date(ts);
    return d.toLocaleString('fr-FR', {
        day: '2-digit', month: '2-digit',
        hour: '2-digit', minute: '2-digit',
    });
};

const fmtShort = (ts) => {
    const d = new Date(ts);
    return d.toLocaleString('fr-FR', {
        hour: '2-digit', minute: '2-digit',
    });
};

const PREDICTION_MAP = {
    0: 'Normal',
    1: 'Reine manquante',
    2: 'Naissance de reine',
    3: 'Pré-essaimage',
    4: 'Essaimage',
    'Normal': 'Normal',
    'Reine manquante': 'Reine manquante',
    'Naissance de reine': 'Naissance de reine',
    'Pré-essaimage': 'Pré-essaimage',
    'Essaimage': 'Essaimage'
};

const fmtValue = (v, unit, sensorKey) => {
    if (v == null || v === '--') return '--';
    if (sensorKey === 'prediction') {
        return PREDICTION_MAP[v] || String(v);
    }
    const num = typeof v === 'number' ? v : parseFloat(v);
    if (isNaN(num)) return String(v);
    return `${num % 1 === 0 ? num : num.toFixed(2)}${unit || ''}`;
};

// ── Sensor icon mapping ──────────────────────────────────────────────────────

const SENSOR_ICONS = {
    temperature: 'thermometer',
    humidity: 'droplet',
    weight: 'package',
    rssi: 'wifi',
    snr: 'radio',
    prediction: 'activity',
};

// ── Interactive Chart ─────────────────────────────────────────────────────────

function findNearest(coords, touchX) {
    let best = 0;
    let bestDist = Infinity;
    coords.forEach((c, i) => {
        const dist = Math.abs(c.x - touchX);
        if (dist < bestDist) { bestDist = dist; best = i; }
    });
    return best;
}

function InteractiveChart({ points, color, selectedIndex, onSelectIndex, sensorKey }) {
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [activeIdx, setActiveIdx] = useState(selectedIndex ?? null);

    const coordsRef = useRef([]);
    const onSelectRef = useRef(onSelectIndex);

    useEffect(() => { onSelectRef.current = onSelectIndex; }, [onSelectIndex]);
    useEffect(() => { setActiveIdx(selectedIndex ?? null); }, [selectedIndex]);

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderGrant: (evt) => {
                const idx = findNearest(coordsRef.current, evt.nativeEvent.locationX);
                setActiveIdx(idx);
                onSelectRef.current?.(idx);
            },
            onPanResponderMove: (evt) => {
                const idx = findNearest(coordsRef.current, evt.nativeEvent.locationX);
                setActiveIdx(idx);
                onSelectRef.current?.(idx);
            },
        })
    ).current;

    const onLayout = e => {
        const { width, height } = e.nativeEvent.layout;
        setSize({ w: width, h: height });
    };

    const { w: W, h: H } = size;
    const nums = (points || []).map(p => (typeof p === 'object' ? p.value : p)).filter(v => v != null);

    const PAD_V = 20;
    const PAD_H = 10;

    let coords = [];
    let linePath = '';
    let fillPath = '';

    if (W && H && nums.length >= 2) {
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const range = max - min || 1;

        coords = nums.map((v, i) => ({
            x: PAD_H + (i / (nums.length - 1)) * (W - PAD_H * 2),
            y: (H - PAD_V) - ((v - min) / range) * (H - PAD_V * 2),
        }));

        linePath = coords.reduce((acc, p, i) => {
            if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            const prev = coords[i - 1];
            const cpX = (prev.x + p.x) / 2;
            return `${acc} C${cpX.toFixed(1)},${prev.y.toFixed(1)} ${cpX.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }, '');
        fillPath = `${linePath} L${(W - PAD_H).toFixed(1)},${H.toFixed(1)} L${PAD_H.toFixed(1)},${H.toFixed(1)} Z`;
    }

    coordsRef.current = coords;

    const active = (activeIdx != null && coords[activeIdx]) ? coords[activeIdx] : null;
    const activeVal = activeIdx != null ? nums[activeIdx] : null;
    const activeTs = activeIdx != null && points[activeIdx]?.ts ? points[activeIdx].ts : null;

    const TOOLTIP_W = sensorKey === 'prediction' ? s(150) : s(120);
    const TOOLTIP_H = s(44);
    const tooltipX = active
        ? (active.x + TOOLTIP_W + s(8) > W ? active.x - TOOLTIP_W - s(8) : active.x + s(8))
        : 0;
    const tooltipY = active ? Math.max(PAD_V, active.y - TOOLTIP_H / 2) : 0;

    if (!W || !H || nums.length < 2) {
        return (
            <View style={{ flex: 1 }} onLayout={onLayout}>
                <View style={StyleSheet.absoluteFill} {...panResponder.panHandlers} />
            </View>
        );
    }

    return (
        <View style={{ flex: 1 }} onLayout={onLayout}>
            <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                <Defs>
                    <LinearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={color} stopOpacity="0.25" />
                        <Stop offset="1" stopColor={color} stopOpacity="0.02" />
                    </LinearGradient>
                </Defs>

                <Path d={fillPath} fill="url(#chartGrad)" stroke="none" />
                <Path d={linePath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                {active && (
                    <G>
                        <Line
                            x1={active.x} y1={PAD_V}
                            x2={active.x} y2={H - PAD_V}
                            stroke={color} strokeWidth="1"
                            strokeDasharray="4,4" opacity={0.5}
                        />
                        <Circle cx={active.x} cy={active.y} r={s(10)} fill={color} opacity={0.15} />
                        <Circle cx={active.x} cy={active.y} r={s(5)} fill={color} />
                        <Circle cx={active.x} cy={active.y} r={s(2.5)} fill="#fff" />

                        <Rect x={tooltipX} y={tooltipY} width={TOOLTIP_W} height={TOOLTIP_H} rx={s(10)} ry={s(10)} fill={color} opacity={0.92} />
                        <SvgText x={tooltipX + TOOLTIP_W / 2} y={tooltipY + s(16)} textAnchor="middle" fill="#fff" fontSize={sensorKey === 'prediction' ? s(10) : s(13)} fontWeight="bold" fontFamily="DMSans_700Bold">
                            {activeVal != null ? fmtValue(activeVal, '', sensorKey) : '--'}
                        </SvgText>
                        {activeTs && (
                            <SvgText x={tooltipX + TOOLTIP_W / 2} y={tooltipY + s(32)} textAnchor="middle" fill="rgba(255,255,255,0.75)" fontSize={s(9)} fontFamily="DMSans_400Regular">
                                {fmt(activeTs)}
                            </SvgText>
                        )}
                    </G>
                )}
            </Svg>

            <View style={StyleSheet.absoluteFill} {...panResponder.panHandlers} />
        </View>
    );
}


// ── Main component ────────────────────────────────────────────────────────────

export default function SensorHistoryModal({ visible, nodeId, sensorKey, label, color, unit, onClose }) {
    const [activeFilter, setActiveFilter] = useState('week');
    const [points, setPoints] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const scaleAnim = useRef(new Animated.Value(0.92)).current;
    const listRef = useRef(null);

    // ── Animate in / out ──────────────────────────────────────────────────────

    useEffect(() => {
        if (visible) {
            setSelectedIndex(null);
            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    friction: 8,
                    tension: 40,
                    useNativeDriver: true,
                }),
                Animated.timing(fadeAnim, {
                    toValue: 1,
                    duration: 220,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.timing(scaleAnim, {
                    toValue: 0.92,
                    duration: 180,
                    useNativeDriver: true,
                }),
                Animated.timing(fadeAnim, {
                    toValue: 0,
                    duration: 180,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [visible]);

    // ── Fetch history from backend downsampled API ────────────────────────────

    const fetchHistory = useCallback(async () => {
        if (!nodeId || !sensorKey || !visible) return;
        setLoading(true);
        setSelectedIndex(null);
        try {
            const url = `/mesures/history?nodeId=${nodeId}&field=${sensorKey}&range=${activeFilter}`;
            const res = await apiFetch(url);
            const data = await res.json();

            // Ensure points are sorted chronologically and filter out nulls
            const sorted = data
                .filter(p => p.value != null)
                .sort((a, b) => a.ts - b.ts);
            
            setPoints(sorted);
        } catch (err) {
            console.warn('[SensorHistoryModal] fetch error:', err.message);
        } finally {
            setLoading(false);
        }
    }, [nodeId, sensorKey, activeFilter, visible]);

    useEffect(() => { fetchHistory(); }, [fetchHistory]);

    // ── Stats ──────────────────────────────────────────────────────────────────

    const nums = points.map(p => p.value).filter(v => typeof v === 'number');
    const statMin = nums.length ? Math.min(...nums) : null;
    const statMax = nums.length ? Math.max(...nums) : null;
    const statAvg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;

    const displayPoint = selectedIndex != null ? points[selectedIndex] : (points.length ? points[points.length - 1] : null);

    // ── List items (reversed: newest first) ───────────────────────────────────
    const reversedPoints = [...points].reverse();
    const listIdxToChartIdx = (listIdx) => points.length - 1 - listIdx;
    const chartIdxToListIdx = (chartIdx) => points.length - 1 - chartIdx;

    const handleChartSelect = (chartIdx) => {
        setSelectedIndex(chartIdx);
        const listIdx = chartIdxToListIdx(chartIdx);
        if (listRef.current && listIdx >= 0) {
            listRef.current.scrollToIndex({ index: listIdx, animated: true, viewPosition: 0.5 });
        }
    };

    const handleRowPress = (listIdx) => {
        const chartIdx = listIdxToChartIdx(listIdx);
        setSelectedIndex(chartIdx);
    };

    // ── Sensor icon ──────────────────────────────────────────────────────────
    const iconName = SENSOR_ICONS[sensorKey] || 'activity';

    // ── Render list row ───────────────────────────────────────────────────────

    const renderItem = ({ item, index }) => {
        const chartIdx = listIdxToChartIdx(index);
        const isSelected = selectedIndex === chartIdx;

        return (
            <TouchableOpacity
                onPress={() => handleRowPress(index)}
                activeOpacity={0.7}
                style={[
                    styles.row,
                    isSelected && { backgroundColor: `${color}14`, borderLeftWidth: 3, borderLeftColor: color },
                ]}
            >
                <View style={[styles.rowIndicator, { backgroundColor: isSelected ? color : Colors.surfaceContainer }]} />
                <View style={styles.rowContent}>
                    <Text style={[styles.rowTime, isSelected && { color: Colors.onSurface, fontFamily: FontFamily.bold }]}>
                        {fmt(item.ts)}
                    </Text>
                    <Text style={[styles.rowValue, isSelected && { color }]}>
                        {fmtValue(item.value, unit, sensorKey)}
                    </Text>
                </View>
                {isSelected && (
                    <View style={[styles.rowSelectDot, { backgroundColor: color }]} />
                )}
            </TouchableOpacity>
        );
    };

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <Modal transparent visible={visible} onRequestClose={onClose} animationType="none">
            <View style={styles.modalOverlay}>
                {/* Backdrop */}
                <TouchableOpacity style={StyleSheet.absoluteFillObject} activeOpacity={1} onPress={onClose}>
                    <Animated.View style={[styles.backdrop, { opacity: fadeAnim }]} />
                </TouchableOpacity>

                {/* Dialog */}
                <Animated.View
                    style={[
                        styles.dialog,
                        {
                            opacity: fadeAnim,
                            transform: [{ scale: scaleAnim }],
                        },
                    ]}
                >
                    {/* ── Dark Header Section ──────────────────────────────── */}
                    <View style={styles.headerSection}>
                        <View style={styles.headerTop}>
                            <View style={[styles.headerIconBadge, { backgroundColor: `${color}25` }]}>
                                <Feather name={iconName} size={s(16)} color={color} />
                            </View>
                            <Text style={styles.headerLabel}>{label}</Text>
                            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                                <Feather name="x" size={s(18)} color={Colors.onSurfaceVariant} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.headerValueRow}>
                            <Text
                                style={[
                                    styles.headerValue,
                                    { color, fontSize: sensorKey === 'prediction' ? s(22) : s(36) }
                                ]}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                            >
                                {displayPoint != null ? fmtValue(displayPoint.value, unit, sensorKey) : '--'}
                            </Text>
                            {displayPoint?.ts && (
                                <Text style={styles.headerTimestamp}>
                                    <Feather name="clock" size={s(10)} color={Colors.onSurfaceVariant} />
                                    {'  '}{fmt(displayPoint.ts)}
                                </Text>
                            )}
                        </View>

                        {/* Stats inline in header */}
                        {nums.length > 0 && sensorKey !== 'prediction' && (
                            <View style={styles.statsRow}>
                                {[
                                    { l: 'Min', v: fmtValue(statMin, unit, sensorKey), icon: 'arrow-down' },
                                    { l: 'Avg', v: fmtValue(statAvg != null ? parseFloat(statAvg.toFixed(2)) : null, unit, sensorKey), icon: 'minus' },
                                    { l: 'Max', v: fmtValue(statMax, unit, sensorKey), icon: 'arrow-up' },
                                    { l: 'Points', v: String(points.length), icon: 'hash' },
                                ].map(({ l, v, icon }) => (
                                    <View key={l} style={styles.statChip}>
                                        <View style={styles.statChipHeader}>
                                            <Feather name={icon} size={s(9)} color={Colors.onSurfaceVariant} />
                                            <Text style={styles.statChipLabel}>{l}</Text>
                                        </View>
                                        <Text style={[styles.statChipValue, { color }]}>{v}</Text>
                                    </View>
                                ))}
                            </View>
                        )}

                        {nums.length > 0 && sensorKey === 'prediction' && (
                            <View style={styles.statsRow}>
                                {[
                                    { l: 'Current', v: fmtValue(points[points.length - 1]?.value, unit, sensorKey), icon: 'activity' },
                                    { l: 'Captures', v: String(points.length), icon: 'hash' },
                                ].map(({ l, v, icon }) => (
                                    <View key={l} style={[styles.statChip, { flex: 1 }]}>
                                        <View style={styles.statChipHeader}>
                                            <Feather name={icon} size={s(9)} color={Colors.onSurfaceVariant} />
                                            <Text style={styles.statChipLabel}>{l}</Text>
                                        </View>
                                        <Text style={[styles.statChipValue, { color, fontSize: s(12) }]} numberOfLines={1}>{v}</Text>
                                    </View>
                                ))}
                            </View>
                        )}
                    </View>

                    {/* ── Light Body Section ────────────────────────────────── */}
                    <View style={styles.bodySection}>
                        {/* Time filter pills */}
                        <View style={styles.filterRow}>
                            {FILTERS.map(f => (
                                <TouchableOpacity
                                    key={f.key}
                                    style={[
                                        styles.pill,
                                        activeFilter === f.key && [styles.pillActive, { backgroundColor: color }],
                                    ]}
                                    onPress={() => setActiveFilter(f.key)}
                                    activeOpacity={0.8}
                                >
                                    <Text style={[
                                        styles.pillText,
                                        activeFilter === f.key && styles.pillTextActive,
                                    ]}>
                                        {f.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        {/* Interactive chart */}
                        <View style={styles.chartArea}>
                            {loading ? (
                                <ActivityIndicator color={color} size="small" style={{ flex: 1 }} />
                            ) : (
                                <InteractiveChart
                                    points={points}
                                    color={color}
                                    selectedIndex={selectedIndex}
                                    onSelectIndex={handleChartSelect}
                                    sensorKey={sensorKey}
                                />
                            )}
                        </View>

                        {/* Chart hint */}
                        {!loading && points.length > 1 && (
                            <Text style={styles.chartHint}>
                                <Feather name="move" size={s(9)} color={Colors.onSurfaceVariant} />
                                {'  '}Drag chart or tap a row to inspect
                            </Text>
                        )}

                        {/* Measurements list */}
                        {loading ? (
                            <View style={styles.loadingBox}>
                                <View style={[styles.loadingSpinner, { borderTopColor: color }]} />
                                <Text style={styles.loadingText}>Fetching data…</Text>
                            </View>
                        ) : points.length === 0 ? (
                            <View style={styles.emptyBox}>
                                <View style={styles.emptyIconCircle}>
                                    <Feather name="inbox" size={s(28)} color={Colors.onSurfaceVariant} />
                                </View>
                                <Text style={styles.emptyTitle}>No data yet</Text>
                                <Text style={styles.emptyText}>Readings will appear here once available</Text>
                            </View>
                        ) : (
                            <FlatList
                                ref={listRef}
                                data={reversedPoints}
                                keyExtractor={(_, i) => String(i)}
                                renderItem={renderItem}
                                showsVerticalScrollIndicator={false}
                                style={{ flex: 1 }}
                                contentContainerStyle={styles.listContent}
                                onScrollToIndexFailed={() => { }}
                                ListHeaderComponent={
                                    <View style={styles.listHeader}>
                                        <Text style={styles.listHeaderText}>Timestamp</Text>
                                        <Text style={styles.listHeaderText}>Value</Text>
                                    </View>
                                }
                            />
                        )}
                    </View>
                </Animated.View>
            </View>
        </Modal>
    );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const DIALOG_W = Math.min(SW * 0.78, s(660));
const DIALOG_H = Math.min(SH * 0.88, s(640));

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: s(20),
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.55)',
    },
    dialog: {
        width: DIALOG_W,
        height: DIALOG_H,
        borderRadius: s(24),
        overflow: 'hidden',
        flexDirection: 'column',
        ...Platform.select({
            ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 20 },
                shadowOpacity: 0.18,
                shadowRadius: 32,
            },
            android: { elevation: 14 },
            web: { boxShadow: '0px 20px 60px rgba(0, 0, 0, 0.18)' },
        }),
    },

    // ── Dark Header ──
    headerSection: {
        backgroundColor: Colors.surface,
        paddingTop: s(20),
        paddingBottom: s(16),
        borderBottomWidth: 1,
        borderBottomColor: Colors.surfaceContainer,
        paddingHorizontal: s(24),
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: s(12),
    },
    headerIconBadge: {
        width: s(32),
        height: s(32),
        borderRadius: s(10),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: s(10),
    },
    headerLabel: {
        flex: 1,
        fontSize: s(14),
        fontFamily: FontFamily.bold,
        color: Colors.onSurfaceVariant,
        letterSpacing: 0.6,
        textTransform: 'uppercase',
    },
    closeBtn: {
        width: s(34),
        height: s(34),
        borderRadius: s(Radius.full),
        backgroundColor: Colors.surfaceContainerLow,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerValueRow: {
        marginBottom: s(14),
    },
    headerValue: {
        fontSize: s(36),
        fontFamily: FontFamily.bold,
        lineHeight: s(42),
    },
    headerTimestamp: {
        fontSize: s(11),
        fontFamily: FontFamily.body,
        color: Colors.onSurfaceVariant,
        marginTop: s(4),
    },

    // ── Stats in header ──
    statsRow: {
        flexDirection: 'row',
        gap: s(8),
    },
    statChip: {
        flex: 1,
        backgroundColor: Colors.surfaceContainerLow,
        borderRadius: s(10),
        paddingVertical: s(8),
        paddingHorizontal: s(10),
    },
    statChipHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(4),
        marginBottom: s(3),
    },
    statChipLabel: {
        fontSize: s(9),
        fontFamily: FontFamily.bold,
        color: Colors.onSurfaceVariant,
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    statChipValue: {
        fontSize: s(14),
        fontFamily: FontFamily.bold,
    },

    // ── Light Body ──
    bodySection: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    filterRow: {
        flexDirection: 'row',
        paddingHorizontal: s(20),
        paddingTop: s(14),
        paddingBottom: s(10),
        gap: s(8),
    },
    pill: {
        flex: 1,
        paddingVertical: s(8),
        borderRadius: s(Radius.full),
        backgroundColor: Colors.surfaceContainer,
        alignItems: 'center',
    },
    pillActive: {
        // backgroundColor set dynamically via color prop
    },
    pillText: {
        fontSize: s(12),
        fontFamily: FontFamily.bold,
        color: Colors.onSurfaceVariant,
    },
    pillTextActive: {
        color: '#fff',
    },
    chartArea: {
        height: s(140),
        marginHorizontal: s(20),
        marginBottom: s(4),
        backgroundColor: Colors.surface,
        borderRadius: s(Radius.md),
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
    },
    chartHint: {
        fontSize: s(9),
        fontFamily: FontFamily.body,
        color: Colors.onSurfaceVariant,
        textAlign: 'center',
        marginBottom: s(10),
        letterSpacing: 0.3,
    },

    // ── Loading / Empty ──
    loadingBox: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: s(12),
        minHeight: s(120),
    },
    loadingSpinner: {
        width: s(32),
        height: s(32),
        borderRadius: s(16),
        borderWidth: 3,
        borderColor: Colors.surfaceContainer,
    },
    loadingText: {
        fontSize: s(13),
        fontFamily: FontFamily.body,
        color: Colors.onSurfaceVariant,
    },
    emptyBox: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: s(8),
        minHeight: s(120),
    },
    emptyIconCircle: {
        width: s(56),
        height: s(56),
        borderRadius: s(28),
        backgroundColor: Colors.surfaceContainer,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: s(4),
    },
    emptyTitle: {
        fontSize: s(15),
        fontFamily: FontFamily.bold,
        color: Colors.onSurface,
    },
    emptyText: {
        fontSize: s(12),
        fontFamily: FontFamily.body,
        color: Colors.onSurfaceVariant,
    },

    // ── List ──
    listContent: {
        paddingHorizontal: s(20),
        paddingBottom: s(20),
    },
    listHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: s(8),
        paddingHorizontal: s(12),
        borderBottomWidth: 1,
        borderBottomColor: Colors.surfaceContainer,
        marginBottom: s(4),
    },
    listHeaderText: {
        fontSize: s(10),
        fontFamily: FontFamily.bold,
        color: Colors.onSurfaceVariant,
        letterSpacing: 0.5,
        textTransform: 'uppercase',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: s(10),
        paddingHorizontal: s(12),
        borderRadius: s(Radius.sm),
        marginBottom: s(2),
        borderLeftWidth: 3,
        borderLeftColor: 'transparent',
    },
    rowIndicator: {
        width: s(4),
        height: s(4),
        borderRadius: s(2),
        marginRight: s(10),
    },
    rowContent: {
        flex: 1,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    rowTime: {
        flex: 1,
        fontSize: s(12),
        fontFamily: FontFamily.body,
        color: Colors.onSurfaceVariant,
    },
    rowValue: {
        fontSize: s(14),
        fontFamily: FontFamily.bold,
        color: Colors.onSurface,
        minWidth: s(80),
        textAlign: 'right',
    },
    rowSelectDot: {
        width: s(6),
        height: s(6),
        borderRadius: s(3),
        marginLeft: s(8),
    },
});

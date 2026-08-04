import React, { useState, useEffect, useCallback } from 'react';
import {
    View, Text, ScrollView, TouchableOpacity, ActivityIndicator,
    StyleSheet, Alert, RefreshControl, useWindowDimensions, StatusBar
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { s } from '../src/utils/scaling';
import { apiFetch } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';

// Weather via Open-Meteo (same pattern as the map card)
async function fetchWeather(lat, lng) {
    if (!lat || !lng) return null;
    try {
        const url = `/weather/forecast?latitude=${lat}&longitude=${lng}&current_weather=true&hourly=relativehumidity_2m&timezone=auto`;
        const res = await apiFetch(url);
        const data = await res.json();
        return {
            temp: data.current_weather?.temperature,
            wind: data.current_weather?.windspeed,
            humidity: data.hourly?.relativehumidity_2m?.[new Date().getHours()] ?? '--'
        };
    } catch {
        return null;
    }
}

export default function RucherDetailScreen({ route, navigation }) {
    const insets = useSafeAreaInsets();
    const isWeb = Platform.OS === 'web';

    const { rucherId, nom } = route.params;
    const [rucher, setRucher] = useState(null);
    const [weather, setWeather] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

    const fetchRucher = useCallback(async () => {
        try {
            const res = await apiFetch(`/ruchers/${rucherId}`);
            if (!res.ok) throw new Error('Erreur serveur');
            const data = await res.json();
            setRucher(data);
            // Fetch weather if coordinates available
            if (data.localisation?.lat && data.localisation?.lng) {
                const w = await fetchWeather(data.localisation.lat, data.localisation.lng);
                setWeather(w);
            }
        } catch (err) {
            Alert.alert('Erreur', err.message);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [rucherId]);

    const deleteRuche = (rucheId, rucheName) => {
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
                            fetchRucher();
                        } catch (err) {
                            Alert.alert('Erreur', err.message);
                        }
                    }
                }
            ]
        );
    };

    useEffect(() => {
        fetchRucher();
        const unsubscribe = navigation.addListener('focus', fetchRucher);
        return unsubscribe;
    }, [navigation, fetchRucher]);

    if (!fontsLoaded || loading) {
        return (
            <View style={[styles.safeArea, {
                paddingTop: isWeb ? 0 : insets.top,
                paddingLeft: isWeb ? 0 : insets.left,
                paddingRight: isWeb ? 0 : insets.right,
                paddingBottom: isWeb ? 0 : insets.bottom,
            }]}>
                <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 60 }} />
            </View>
        );
    }

    const ruches = rucher?.ruches ?? [];
    const alertCount = ruches.filter(r => r.comportement === 'Agressive').length;

    return (
        <View style={[styles.safeArea, {
            paddingTop: isWeb ? 0 : insets.top,
            paddingLeft: isWeb ? 0 : insets.left,
            paddingRight: isWeb ? 0 : insets.right,
            paddingBottom: isWeb ? 0 : insets.bottom,
        }]}>
            <ScrollView
                contentContainerStyle={styles.scroll}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchRucher(); }} tintColor={Colors.primary} />}
            >
                <View style={styles.contentWrapper}>
                    {/* Nav header */}
                    <View style={styles.navHeader}>
                        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
                            <Ionicons name="chevron-back" size={22} color={Colors.onSurface} />
                            <Text style={styles.backText}>Ruchers</Text>
                        </TouchableOpacity>
                    </View>

                    {/* Hero */}
                    <View style={styles.heroCard}>
                        <View style={styles.heroTop}>
                            <View>
                                <Text style={styles.heroLabel}>SITE APICOLE</Text>
                                <Text style={styles.heroName}>{rucher?.nom ?? nom}</Text>
                                <View style={styles.heroMeta}>
                                    <Ionicons name="location-outline" size={14} color="rgba(255,255,255,0.7)" />
                                    <Text style={styles.heroAddress}>{rucher?.localisation?.adresse ?? '--'}</Text>
                                </View>
                            </View>
                            <View style={styles.heroIconWrap}>
                                <Ionicons name="leaf" size={32} color="rgba(255,255,255,0.3)" />
                            </View>
                        </View>

                        {/* Quick stats row */}
                        <View style={styles.heroStats}>
                            <View style={styles.heroStat}>
                                <Text style={styles.heroStatValue}>{ruches.length}</Text>
                                <Text style={styles.heroStatLabel}>Ruches</Text>
                            </View>
                            <View style={styles.heroStatDivider} />
                            <View style={styles.heroStat}>
                                <Text style={styles.heroStatValue}>{alertCount}</Text>
                                <Text style={styles.heroStatLabel}>Alertes</Text>
                            </View>
                            {weather && (
                                <>
                                    <View style={styles.heroStatDivider} />
                                    <View style={styles.heroStat}>
                                        <Text style={styles.heroStatValue}>{weather.temp}°C</Text>
                                        <Text style={styles.heroStatLabel}>Météo</Text>
                                    </View>
                                    <View style={styles.heroStatDivider} />
                                    <View style={styles.heroStat}>
                                        <Text style={styles.heroStatValue}>{weather.humidity}%</Text>
                                        <Text style={styles.heroStatLabel}>Humidité</Text>
                                    </View>
                                </>
                            )}
                        </View>
                    </View>

                    {/* Ruches section */}
                    <View style={styles.sectionHeader}>
                        <Text style={styles.sectionTitle}>Ruches du site</Text>
                        <TouchableOpacity
                            style={styles.addHiveBtn}
                            onPress={() => navigation.navigate('Overview')}
                        >
                            <Ionicons name="add" size={18} color={Colors.onSurface} />
                            <Text style={styles.addHiveBtnText}>Ajouter</Text>
                        </TouchableOpacity>
                    </View>

                    {ruches.length === 0 && (
                        <View style={styles.emptyState}>
                            <Ionicons name="apps-outline" size={48} color={Colors.surfaceContainer} />
                            <Text style={styles.emptyTitle}>Aucune ruche</Text>
                            <Text style={styles.emptySubtitle}>Ce rucher n'a pas encore de ruches associées.</Text>
                        </View>
                    )}

                    {ruches.map((ruche) => {
                        const isAlert = ruche.comportement === 'Agressive';
                        return (
                            <TouchableOpacity
                                key={ruche._id}
                                style={[styles.rucheCard, isAlert && styles.rucheCardAlert]}
                                activeOpacity={0.85}
                                onPress={() => navigation.navigate('DetailsRuche', { rucheId: ruche._id })}
                                onLongPress={() => deleteRuche(ruche._id, ruche.nom)}
                            >
                                <View style={styles.rucheLeft}>
                                    <View style={[styles.rucheIcon, isAlert && styles.rucheIconAlert]}>
                                        <Ionicons name="apps" size={18} color={isAlert ? Colors.error : Colors.brandForest} />
                                    </View>
                                    <View>
                                        <Text style={styles.rucheName}>{ruche.nom}</Text>
                                        <Text style={styles.rucheType}>{ruche.typeRuche ?? 'Dadant'}</Text>
                                    </View>
                                </View>
                                <View style={styles.rucheRight}>
                                    <View style={[styles.statusBadge, isAlert ? styles.badgeAlert : styles.badgeOk]}>
                                        <Text style={[styles.statusBadgeText, isAlert ? styles.badgeAlertText : styles.badgeOkText]}>
                                            {isAlert ? 'ALERTE' : 'OK'}
                                        </Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color={Colors.surfaceContainer} />
                                </View>
                            </TouchableOpacity>
                        );
                    })}

                    <View style={{ height: 40 }} />
                </View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: Colors.background },
    scroll: { paddingBottom: s(40) },
    contentWrapper: { 
        maxWidth: 1024, 
        alignSelf: 'center', 
        width: '100%', 
        padding: s(Spacing.lg),
    },

    navHeader: { marginBottom: s(16), marginTop: s(8) },
    backBtn: { flexDirection: 'row', alignItems: 'center', gap: s(4) },
    backText: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.onSurface },

    heroCard: {
        backgroundColor: Colors.brandForest,
        borderRadius: s(Radius.lg),
        padding: s(24),
        marginBottom: s(32),
    },
    heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: s(28) },
    heroLabel: { fontSize: s(11), fontFamily: FontFamily.bold, color: Colors.primary, letterSpacing: 1.5, marginBottom: s(6) },
    heroName: { fontSize: s(28), fontFamily: FontFamily.bold, color: Colors.surface, marginBottom: s(8) },
    heroMeta: { flexDirection: 'row', alignItems: 'center', gap: s(4) },
    heroAddress: { fontSize: s(13), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.7)' },
    heroIconWrap: { padding: s(8) },

    heroStats: { flexDirection: 'row', alignItems: 'center' },
    heroStat: { flex: 1, alignItems: 'center' },
    heroStatValue: { fontSize: s(22), fontFamily: FontFamily.bold, color: Colors.surface, marginBottom: s(2) },
    heroStatLabel: { fontSize: s(11), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.6)' },
    heroStatDivider: { width: 1, height: s(36), backgroundColor: 'rgba(255,255,255,0.15)' },

    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: s(16)
    },
    sectionTitle: { fontSize: s(20), fontFamily: FontFamily.bold, color: Colors.onSurface },
    addHiveBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(6),
        backgroundColor: Colors.surface,
        borderRadius: s(Radius.sm),
        paddingHorizontal: s(16),
        paddingVertical: s(10),
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
    },
    addHiveBtnText: { fontSize: s(13), fontFamily: FontFamily.bold, color: Colors.onSurface },

    emptyState: { alignItems: 'center', paddingVertical: s(60), gap: s(10) },
    emptyTitle: { fontSize: s(18), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant },
    emptySubtitle: { fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, textAlign: 'center', maxWidth: s(260) },

    rucheCard: {
        backgroundColor: Colors.surface,
        borderRadius: s(Radius.md),
        padding: s(16),
        marginBottom: s(12),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
    },
    rucheCardAlert: { borderColor: Colors.error, borderLeftWidth: 4, borderLeftColor: Colors.error },
    rucheLeft: { flexDirection: 'row', alignItems: 'center', gap: s(14) },
    rucheIcon: {
        width: s(40),
        height: s(40),
        borderRadius: s(10),
        backgroundColor: Colors.surfaceContainerLow,
        alignItems: 'center',
        justifyContent: 'center'
    },
    rucheIconAlert: { backgroundColor: Colors.errorContainer },
    rucheName: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(2) },
    rucheType: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
    rucheRight: { flexDirection: 'row', alignItems: 'center', gap: s(10) },

    statusBadge: { paddingHorizontal: s(10), paddingVertical: s(4), borderRadius: s(8) },
    badgeOk: { backgroundColor: Colors.primary + '20' },
    badgeAlert: { backgroundColor: Colors.errorContainer },
    statusBadgeText: { fontSize: s(11), fontFamily: FontFamily.bold },
    badgeOkText: { color: Colors.onPrimary },
    badgeAlertText: { color: Colors.error },
});

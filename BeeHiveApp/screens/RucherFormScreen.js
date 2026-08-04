import React, { useState } from 'react';
import {
    View, Text, ScrollView, TouchableOpacity, TextInput,
    StyleSheet, Alert, ActivityIndicator, Platform
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import * as Location from 'expo-location';
import { s } from '../src/utils/scaling';
import { apiFetch } from '../src/api';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';

function toISODateString(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

const isWeb = Platform.OS === 'web';

export default function RucherFormScreen({ navigation }) {
    const insets = useSafeAreaInsets();
    const [nom, setNom] = useState('');
    const [lieu, setLieu] = useState('');
    const [dateCreation, setDateCreation] = useState(toISODateString(new Date()));
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState({});
    const [coordinates, setCoordinates] = useState(null);
    const [geocoding, setGeocoding] = useState(false);

    const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });

    const validate = () => {
        const e = {};
        if (!nom.trim()) e.nom = 'Le nom est obligatoire';
        if (!lieu.trim()) e.lieu = 'Le lieu est obligatoire';
        if (dateCreation && !/^\d{4}-\d{2}-\d{2}$/.test(dateCreation)) e.dateCreation = 'Format attendu : AAAA-MM-JJ';
        setErrors(e);
        return Object.keys(e).length === 0;
    };

    const getLocationFromDevice = async () => {
        setGeocoding(true);
        setErrors(e => ({ ...e, lieu: null }));
        try {
            let { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission refusée', 'Impossible de récupérer la position sans permission.');
                setGeocoding(false);
                return;
            }

            let location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            const lat = location.coords.latitude;
            const lng = location.coords.longitude;
            setCoordinates({ lat, lng });

            let reverse = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
            if (reverse && reverse.length > 0) {
                const addr = reverse[0];
                const placeName = [addr.city || addr.town || addr.village, addr.region, addr.country].filter(Boolean).join(', ');
                setLieu(placeName || 'Position GPS');
            } else {
                setLieu('Position GPS');
            }
        } catch (error) {
            Alert.alert('Erreur', 'Impossible de récupérer la position.');
        } finally {
            setGeocoding(false);
        }
    };

    const handleSave = async () => {
        if (!validate()) return;
        setSaving(true);
        try {
            let finalLieu = lieu.trim();
            if (!finalLieu.includes(',') && !finalLieu.toLowerCase().includes('france')) {
                finalLieu = `${finalLieu}, France`;
            }

            const body = {
                nom: nom.trim(),
                localisation: {
                    adresse: finalLieu,
                    ...(coordinates ? { lat: coordinates.lat, lng: coordinates.lng } : {}),
                },
                dateCreation: dateCreation ? new Date(dateCreation).toISOString() : new Date().toISOString()
            };

            const res = await apiFetch('/ruchers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Erreur lors de la création');
            }
            navigation.goBack();
        } catch (err) {
            Alert.alert('Erreur', err.message);
        } finally {
            setSaving(false);
        }
    };

    if (!fontsLoaded) {
        return (
            <SafeAreaView style={[styles.safeArea, {
                paddingTop: isWeb ? 0 : insets.top,
                paddingLeft: isWeb ? 0 : insets.left,
                paddingRight: isWeb ? 0 : insets.right,
                paddingBottom: isWeb ? 0 : insets.bottom,
            }]}>
                <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 60 }} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={[styles.safeArea, {
            paddingTop: isWeb ? 0 : insets.top,
            paddingLeft: isWeb ? 0 : insets.left,
            paddingRight: isWeb ? 0 : insets.right,
            paddingBottom: isWeb ? 0 : insets.bottom,
        }]}>
            <View style={styles.topBar}>
                <TouchableOpacity style={styles.backBtn} activeOpacity={0.7} onPress={() => navigation.goBack()}>
                    <Feather name="chevron-left" size={24} color={Colors.onSurface} />
                    <Text style={styles.backText}>Ruchers</Text>
                </TouchableOpacity>

                <Text style={styles.screenTitle}>Nouveau Rucher</Text>

                <View style={{ flex: 1 }} />

                <TouchableOpacity 
                    style={[styles.saveFab, saving && styles.saveFabDisabled]} 
                    onPress={handleSave}
                    disabled={saving}
                >
                    {saving ? (
                        <ActivityIndicator color={Colors.onPrimary} />
                    ) : (
                        <>
                            <Feather name="check" size={20} color={Colors.onPrimary} />
                            <Text style={styles.saveFabText}>Enregistrer</Text>
                        </>
                    )}
                </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
                <View style={styles.contentWrapper}>
                    <Text style={styles.screenSubtitle}>Configurez votre nouveau site apicole</Text>

                    <View style={styles.grid}>
                        <View style={styles.card}>
                            <View style={styles.cardHeader}>
                                <Feather name="info" size={18} color={Colors.primary} />
                                <Text style={styles.cardTitle}>IDENTITÉ</Text>
                            </View>

                            <View style={styles.fieldGroup}>
                                <Text style={styles.label}>Nom du rucher *</Text>
                                <TextInput
                                    style={[styles.input, errors.nom && styles.inputError]}
                                    placeholder="ex: Rucher des vallons"
                                    placeholderTextColor={Colors.onSurfaceVariant + '88'}
                                    value={nom}
                                    onChangeText={(v) => { setNom(v); setErrors(e => ({ ...e, nom: null })); }}
                                />
                                {errors.nom && <Text style={styles.errorText}>{errors.nom}</Text>}
                            </View>

                            <View style={styles.fieldGroup}>
                                <Text style={styles.label}>Date d'installation</Text>
                                <TextInput
                                    style={[styles.input, errors.dateCreation && styles.inputError]}
                                    placeholder="AAAA-MM-JJ"
                                    placeholderTextColor={Colors.onSurfaceVariant + '88'}
                                    value={dateCreation}
                                    onChangeText={(v) => { setDateCreation(v); setErrors(e => ({ ...e, dateCreation: null })); }}
                                    maxLength={10}
                                />
                                {errors.dateCreation && <Text style={styles.errorText}>{errors.dateCreation}</Text>}
                            </View>
                        </View>

                        <View style={styles.card}>
                            <View style={styles.cardHeader}>
                                <Feather name="map-pin" size={18} color={Colors.primary} />
                                <Text style={styles.cardTitle}>LOCALISATION</Text>
                            </View>

                            <View style={styles.fieldGroup}>
                                <Text style={styles.label}>Position GPS *</Text>
                                
                                <TouchableOpacity 
                                    style={styles.locationBtn}
                                    onPress={getLocationFromDevice}
                                    activeOpacity={0.7}
                                >
                                    <Feather name="navigation" size={18} color={Colors.primary} />
                                    <Text style={styles.locationBtnText}>
                                        {lieu ? "Mettre à jour la position" : "Récupérer ma position GPS"}
                                    </Text>
                                </TouchableOpacity>

                                {errors.lieu && <Text style={styles.errorText}>{errors.lieu}</Text>}
                                
                                {geocoding && (
                                    <View style={styles.geocodeStatus}>
                                        <ActivityIndicator size="small" color={Colors.primary} />
                                        <Text style={styles.geocodeText}>Calcul des coordonnées...</Text>
                                    </View>
                                )}
                                
                                {coordinates && !geocoding && (
                                    <View style={styles.coordBox}>
                                        <Text style={styles.coordText}>
                                            <Text style={{ fontFamily: FontFamily.bold }}>Coordonnées : </Text>
                                            {coordinates.lat.toFixed(6)}, {coordinates.lng.toFixed(6)}
                                        </Text>
                                        <Text style={styles.addressText} numberOfLines={2}>{lieu}</Text>
                                    </View>
                                )}
                            </View>

                            <View style={styles.tipBox}>
                                <Feather name="shield" size={16} color={Colors.primary} />
                                <Text style={styles.tipText}>
                                    Les coordonnées permettent d'afficher vos ruches sur la carte globale.
                                </Text>
                            </View>
                        </View>
                    </View>
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: Colors.background },
    
    topBar: {
        height: s(64),
        backgroundColor: Colors.surface,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: s(Spacing.lg),
        borderBottomWidth: 1,
        borderBottomColor: Colors.surfaceContainer,
        gap: s(Spacing.md),
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', minWidth: s(56), minHeight: s(56), gap: s(4) },
    backText: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurface },
    screenTitle: { fontSize: s(22), fontFamily: FontFamily.bold, color: Colors.onSurface },
    
    saveFab: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primary,
        paddingHorizontal: s(20),
        paddingVertical: s(10),
        borderRadius: s(Radius.full),
        gap: s(8),
    },
    saveFabDisabled: { opacity: 0.5 },
    saveFabText: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.onPrimary },

    scroll: { paddingBottom: s(60) },
    contentWrapper: { maxWidth: s(900), alignSelf: 'center', width: '100%', padding: s(Spacing.lg) },

    screenSubtitle: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginBottom: s(32) },

    grid: {
        flexDirection: isWeb ? 'row' : 'column',
        gap: s(20),
    },
    card: {
        flex: 1,
        backgroundColor: Colors.surface,
        borderRadius: Radius.lg,
        padding: s(24),
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
    },
    cardHeader: { flexDirection: 'row', alignItems: 'center', gap: s(10), marginBottom: s(24) },
    cardTitle: { fontSize: s(13), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant, letterSpacing: 1 },

    fieldGroup: { marginBottom: s(20) },
    label: { fontSize: s(14), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(8) },

    input: {
        backgroundColor: Colors.surfaceContainerLow,
        borderRadius: Radius.md,
        paddingHorizontal: s(16),
        height: s(56),
        fontSize: s(16),
        fontFamily: FontFamily.body,
        color: Colors.onSurface,
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
    },
    inputError: { borderColor: Colors.error },
    errorText: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.error, marginTop: s(4) },

    locationBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: s(8),
        backgroundColor: Colors.surfaceContainerLow,
        borderRadius: Radius.md,
        height: s(56),
        borderWidth: 1,
        borderColor: Colors.primary,
        borderStyle: 'dashed',
    },
    locationBtnText: {
        fontSize: s(15),
        fontFamily: FontFamily.bold,
        color: Colors.primary,
    },

    coordBox: {
        marginTop: s(12),
        padding: s(12),
        backgroundColor: Colors.surfaceContainerLow,
        borderRadius: Radius.sm,
        borderLeftWidth: 3,
        borderLeftColor: Colors.primary,
    },
    coordText: { fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurface },
    addressText: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginTop: s(4) },

    geocodeStatus: { flexDirection: 'row', alignItems: 'center', gap: s(8), marginTop: s(10) },
    geocodeText: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },

    tipBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(10),
        backgroundColor: Colors.primary + '10',
        padding: s(14),
        borderRadius: Radius.md,
    },
    tipText: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, flex: 1, lineHeight: s(18) },
});

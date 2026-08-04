import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useHiveStream } from '../context/MqttContext';
import { Colors } from '../src/theme';

// ─────────────────────────────────────────────────────────────────────────────
//  ConnectionStatusBanner
//
//  Shows a non-intrusive banner at the top of the app when the SSE stream
//  is in a degraded state (reconnecting or failed). Invisible when connected.
// ─────────────────────────────────────────────────────────────────────────────

export default function ConnectionStatusBanner() {
    const { status, retryConnection } = useHiveStream();

    if (status === 'connected' || status === 'initializing' || status === 'connecting') {
        return null; // Don't show anything when healthy or during initial connect
    }

    const isFailed = status === 'failed';

    return (
        <View style={[styles.banner, isFailed ? styles.bannerFailed : styles.bannerReconnecting]}>
            <View style={styles.content}>
                <Ionicons
                    name={isFailed ? 'cloud-offline' : 'cloud-outline'}
                    size={18}
                    color={Colors.surface}
                    style={styles.icon}
                />
                <Text style={styles.text}>
                    {isFailed
                        ? 'Connexion au serveur perdue'
                        : 'Reconnexion en cours…'}
                </Text>
            </View>
            {isFailed && (
                <TouchableOpacity
                    style={styles.retryButton}
                    onPress={retryConnection}
                    activeOpacity={0.7}
                >
                    <Ionicons name="refresh" size={14} color={Colors.surface} />
                    <Text style={styles.retryText}>Réessayer</Text>
                </TouchableOpacity>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    banner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 10,
    },
    bannerReconnecting: {
        backgroundColor: Colors.secondary,
    },
    bannerFailed: {
        backgroundColor: Colors.error,
    },
    content: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    icon: {
        marginRight: 8,
    },
    text: {
        color: Colors.surface,
        fontSize: 13,
        fontWeight: '600',
    },
    retryButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        marginLeft: 12,
    },
    retryText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '600',
        marginLeft: 4,
    },
});

import React, { useState } from 'react';
import { useFonts, DMSans_400Regular, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    Image,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Alert
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { s } from '../src/utils/scaling';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { loginRequest, getCurrentIP, validateInvite, acceptInvite } from '../src/api';

const beesafelogo = require('../assets/beesafelogo.png');

export default function LoginScreen({ onLoginSuccess, onBackToChangeServer }) {
    const [fontsLoaded] = useFonts({ DMSans_400Regular, DMSans_700Bold });
    const [mode, setMode] = useState('login'); // 'login' | 'invite'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    // Invitation acceptance state
    const [code, setCode] = useState('');
    const [invite, setInvite] = useState(null); // validated invitation info

    const currentServerIp = getCurrentIP();

    if (!fontsLoaded) return null;

    const handleLogin = async () => {
        if (!email.trim() || !password.trim()) {
            Alert.alert('Erreur', 'Veuillez saisir votre email et votre mot de passe.');
            return;
        }

        setLoading(true);
        try {
            await loginRequest(email.trim(), password);
            onLoginSuccess();
        } catch (err) {
            let errorMsg = 'Identifiants incorrects';
            const msg = (err.message || '').toLowerCase();
            if (msg.includes('network') || msg.includes('fetch') || msg.includes('connect') || msg.includes('failed')) {
                errorMsg = 'Serveur injoignable — vérifiez le serveur sélectionné';
            }
            Alert.alert('Erreur de connexion', errorMsg);
        } finally {
            setLoading(false);
        }
    };

    const handleValidateCode = async () => {
        if (!code.trim()) {
            Alert.alert('Code requis', 'Saisissez le code d\'invitation reçu.');
            return;
        }
        setLoading(true);
        try {
            const info = await validateInvite(code.trim());
            if (!info?.valid) {
                Alert.alert('Code invalide', info?.message || 'Ce code est invalide ou expiré.');
                return;
            }
            setInvite(info);         // reveals the password fields
            setEmail(info.email);    // locked
        } catch (err) {
            Alert.alert('Erreur', 'Impossible de vérifier le code — vérifiez le serveur.');
        } finally {
            setLoading(false);
        }
    };

    const handleAcceptInvite = async () => {
        if (password.length < 12) {
            Alert.alert('Mot de passe', 'Choisissez un mot de passe de 12 caractères minimum.');
            return;
        }
        setLoading(true);
        try {
            await acceptInvite({ token: code.trim(), password });
            onLoginSuccess();
        } catch (err) {
            Alert.alert('Erreur', err.message || 'Échec de l\'activation.');
        } finally {
            setLoading(false);
        }
    };

    const switchMode = (next) => {
        setMode(next);
        setPassword('');
        setInvite(null);
        if (next === 'login') { setCode(''); setEmail(''); }
    };

    return (
        <SafeAreaView style={styles.container}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={{ flex: 1 }}
            >
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                >
                    <View style={styles.header}>
                        <Image source={beesafelogo} style={styles.logo} />
                    </View>

                    {mode === 'login' ? (
                    <View style={styles.form}>
                        <Text style={styles.inputLabel}>Adresse Email</Text>
                        <View style={styles.inputContainer}>
                            <Ionicons name="mail-outline" size={s(20)} color={Colors.onSurfaceVariant} style={styles.inputIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="email@exemple.com"
                                placeholderTextColor={Colors.onSurfaceVariant}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoCorrect={false}
                                value={email}
                                onChangeText={setEmail}
                                editable={!loading}
                            />
                        </View>

                        <Text style={styles.inputLabel}>Mot de passe</Text>
                        <View style={styles.inputContainer}>
                            <Ionicons name="lock-closed-outline" size={s(20)} color={Colors.onSurfaceVariant} style={styles.inputIcon} />
                            <TextInput
                                style={styles.input}
                                placeholder="••••••••"
                                placeholderTextColor={Colors.onSurfaceVariant}
                                secureTextEntry={!showPassword}
                                autoCapitalize="none"
                                autoCorrect={false}
                                value={password}
                                onChangeText={setPassword}
                                editable={!loading}
                            />
                            <TouchableOpacity
                                onPress={() => setShowPassword(!showPassword)}
                                style={styles.eyeIcon}
                            >
                                <Ionicons
                                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                                    size={s(20)}
                                    color={Colors.onSurfaceVariant}
                                />
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                            style={styles.loginButton}
                            onPress={handleLogin}
                            disabled={loading}
                            activeOpacity={0.8}
                        >
                            {loading ? (
                                <ActivityIndicator color={Colors.onPrimary} />
                            ) : (
                                <Text style={styles.loginButtonText}>Se connecter</Text>
                            )}
                        </TouchableOpacity>

                        <TouchableOpacity onPress={() => switchMode('invite')} style={styles.linkBtn} disabled={loading}>
                            <Ionicons name="key-outline" size={s(15)} color={Colors.brandForest} />
                            <Text style={styles.linkText}>J'ai un code d'invitation</Text>
                        </TouchableOpacity>
                    </View>
                    ) : (
                    <View style={styles.form}>
                        <Text style={styles.inputLabel}>Code d'invitation</Text>
                        <View style={styles.inputContainer}>
                            <Ionicons name="key-outline" size={s(20)} color={Colors.onSurfaceVariant} style={styles.inputIcon} />
                            <TextInput
                                style={[styles.input, { letterSpacing: s(4), fontFamily: FontFamily.bold }]}
                                placeholder="Ex : KPXTR"
                                placeholderTextColor={Colors.onSurfaceVariant}
                                autoCapitalize="characters"
                                autoCorrect={false}
                                maxLength={6}
                                value={code}
                                onChangeText={(t) => setCode(t.toUpperCase())}
                                editable={!loading && !invite}
                            />
                        </View>

                        {!invite ? (
                            <TouchableOpacity
                                style={styles.loginButton}
                                onPress={handleValidateCode}
                                disabled={loading}
                                activeOpacity={0.8}
                            >
                                {loading ? <ActivityIndicator color={Colors.onPrimary} />
                                    : <Text style={styles.loginButtonText}>Vérifier le code</Text>}
                            </TouchableOpacity>
                        ) : (
                            <>
                                <Text style={styles.inviteInfo}>
                                    Invitation pour <Text style={styles.serverIp}>{invite.email}</Text>
                                    {invite.invitedBy ? ` — de ${invite.invitedBy}` : ''}
                                </Text>

                                <Text style={styles.inputLabel}>Choisissez un mot de passe</Text>
                                <View style={styles.inputContainer}>
                                    <Ionicons name="lock-closed-outline" size={s(20)} color={Colors.onSurfaceVariant} style={styles.inputIcon} />
                                    <TextInput
                                        style={styles.input}
                                        placeholder="12 caractères minimum"
                                        placeholderTextColor={Colors.onSurfaceVariant}
                                        secureTextEntry={!showPassword}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        value={password}
                                        onChangeText={setPassword}
                                        editable={!loading}
                                    />
                                    <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                                        <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={s(20)} color={Colors.onSurfaceVariant} />
                                    </TouchableOpacity>
                                </View>

                                <TouchableOpacity
                                    style={styles.loginButton}
                                    onPress={handleAcceptInvite}
                                    disabled={loading}
                                    activeOpacity={0.8}
                                >
                                    {loading ? <ActivityIndicator color={Colors.onPrimary} />
                                        : <Text style={styles.loginButtonText}>Activer mon compte</Text>}
                                </TouchableOpacity>
                            </>
                        )}

                        <TouchableOpacity onPress={() => switchMode('login')} style={styles.linkBtn} disabled={loading}>
                            <Ionicons name="arrow-back" size={s(15)} color={Colors.brandForest} />
                            <Text style={styles.linkText}>Retour à la connexion</Text>
                        </TouchableOpacity>
                    </View>
                    )}

                    <View style={styles.serverInfo}>
                        <Text style={styles.serverText}>
                            Connecté au serveur : <Text style={styles.serverIp}>{currentServerIp}</Text>
                        </Text>
                        <TouchableOpacity
                            onPress={onBackToChangeServer}
                            style={styles.changeServerBtn}
                            disabled={loading}
                        >
                            <Ionicons name="swap-horizontal" size={s(14)} color={Colors.brandForest} />
                            <Text style={styles.changeServerText}>Changer de réseau</Text>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.surface,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingHorizontal: s(24),
        paddingVertical: s(40),
    },
    header: {
        alignItems: 'center',
        marginBottom: s(32),
    },
    logo: {
        width: s(160),
        height: s(160),
        resizeMode: 'contain',
        marginBottom: 0,
    },
    title: {
        fontFamily: FontFamily.display,
        fontSize: s(32),
        color: Colors.onSurface,
        fontWeight: 'bold',
    },
    subtitle: {
        fontFamily: FontFamily.body,
        fontSize: s(14),
        color: Colors.onSurfaceVariant,
        marginTop: s(4),
    },
    form: {
        width: '100%',
        paddingVertical: s(10),
    },
    inputLabel: {
        fontFamily: FontFamily.bold,
        fontSize: s(14),
        color: Colors.onSurface,
        marginBottom: s(6),
        marginTop: s(12),
        fontWeight: '600',
    },
    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderRadius: s(16),
        borderWidth: 1,
        borderColor: Colors.surfaceContainer,
        paddingHorizontal: s(16),
        height: s(56),
        marginBottom: s(16),
    },
    inputIcon: {
        marginRight: s(8),
    },
    input: {
        flex: 1,
        fontFamily: FontFamily.body,
        fontSize: s(15),
        color: Colors.onSurface,
        height: '100%',
        paddingVertical: 0,
    },
    eyeIcon: {
        padding: s(4),
    },
    loginButton: {
        backgroundColor: Colors.primary,
        height: s(56),
        borderRadius: s(50),
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: s(20),
        width: '100%',
    },
    loginButtonText: {
        fontFamily: FontFamily.bold,
        fontSize: s(16),
        color: Colors.onPrimary,
        fontWeight: 'bold',
    },
    serverInfo: {
        alignItems: 'center',
        marginTop: s(32),
    },
    serverText: {
        fontFamily: FontFamily.body,
        fontSize: s(13),
        color: Colors.onSurfaceVariant,
    },
    serverIp: {
        fontFamily: FontFamily.bold,
        fontWeight: 'bold',
        color: Colors.onSurface,
    },
    changeServerBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: s(8),
        padding: s(6),
        gap: s(4),
    },
    changeServerText: {
        fontFamily: FontFamily.bold,
        fontSize: s(13),
        color: Colors.brandForest,
        fontWeight: '600',
    },
    linkBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: s(6),
        marginTop: s(18),
        padding: s(8),
    },
    linkText: {
        fontFamily: FontFamily.bold,
        fontSize: s(14),
        color: Colors.brandForest,
        fontWeight: '600',
    },
    inviteInfo: {
        fontFamily: FontFamily.body,
        fontSize: s(13),
        color: Colors.onSurfaceVariant,
        textAlign: 'center',
        marginTop: s(4),
        marginBottom: s(12),
    },
});

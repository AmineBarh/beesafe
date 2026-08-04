import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, Pressable, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import RuchesOverview from './screens/RuchesOverview';
import VueGlobale from './screens/VueGlobale';
import InterventionScreen from './screens/InterventionScreen';
import RucherListScreen from './screens/RucherListScreen';
import RucherFormScreen from './screens/RucherFormScreen';
import RucherDetailScreen from './screens/RucherDetailScreen';
import ApiculteurListScreen from './screens/ApiculteurListScreen';
import DetectionScreen from './screens/DetectionScreen';
import FrameAnalysisScreen from './screens/FrameAnalysisScreen';
import LoginScreen from './screens/LoginScreen';
import { HiveDataProvider } from './context/HiveDataContext';
import { StreamProvider } from './context/MqttContext';
import ConnectionStatusBanner from './components/ConnectionStatusBanner';
import { IP_OPTIONS, setServerIP, getToken, setOnUnauthorized, getPersistedServerIP, setOnResetServer } from './src/api';
import { Colors } from './src/theme';
import { s } from './src/utils/scaling';
import beesafelogo from './assets/splash-icon.png';

// ── Root error boundary — catches JS crashes so they appear on screen ──────
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }

  componentDidCatch(error, info) {
    this.setState({ error, info });
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}> BeeSafe - Crash détecté</Text>
          <ScrollView>
            <Text style={styles.errorMsg}>{String(this.state.error)}</Text>
            <Text style={styles.errorStack}>
              {this.state.info?.componentStack ?? ''}
            </Text>
          </ScrollView>
        </View>
      );
    }
    return this.props.children;
  }
}

const Stack = createNativeStackNavigator();

export default function App() {
  const [serverReady, setServerReady] = useState(false);
  const [selectedIp, setSelectedIp] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [selectedNetwork, setSelectedNetwork] = useState(null);

  useEffect(() => {
    // Configure unauthorized callback
    setOnUnauthorized(() => {
      setIsAuthenticated(false);
    });

    // Configure reset server callback — only reset the server picker; keep the
    // authenticated session so IP changes don't force a re-login. Actual logout
    // clears the token via `logout` / clearToken, which triggers
    // setOnUnauthorized below and returns the user to the login screen.
    setOnResetServer(() => {
      setServerReady(false);
    });

    // Check for existing server IP and token
    const checkAuthAndServer = async () => {
      try {
        const savedIp = await getPersistedServerIP();
        if (savedIp) {
          setServerIP(savedIp);
          setSelectedIp(savedIp);
          setServerReady(true);
        }

        const token = await getToken();
        if (token) {
          setIsAuthenticated(true);
        }
      } catch (e) {
        console.warn('Auth/Server check error:', e);
      } finally {
        setIsCheckingAuth(false);
      }
    };
    checkAuthAndServer();
  }, []);

  const pickServer = (network, ip) => {
    setSelectedNetwork(network);
    setSelectedIp(ip);
    setTimeout(() => {
      setServerIP(ip);
      setServerReady(true);
    }, 200);
  };

  // ── Loading screen when verifying token ─────────────────────────────────────
  if (isCheckingAuth) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={[styles.splash, { justifyContent: 'center', alignItems: 'center' }]}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  // ── Server picker screen ───────────────────────────────────────────────────
  if (!serverReady) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.splash}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
            <View style={styles.headerArea}>
              <Image source={beesafelogo} style={styles.logo} />
              <Text style={styles.splashSubtext}>Choisissez votre réseau</Text>
            </View>

            <View style={styles.optionsContainer}>
              <TouchableOpacity
                activeOpacity={1}
                style={[
                  styles.networkCard,
                  selectedNetwork === 'private' && styles.networkCardActive
                ]}
                onPress={() => pickServer('private', IP_OPTIONS.private)}
              >
                <View style={styles.iconBox}>
                  <MaterialCommunityIcons name="school" size={s(24)} color="#333333" />
                </View>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>Réseau Campus</Text>
                  <Text style={styles.cardIp}>{IP_OPTIONS.private || 'Non défini'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={s(20)} color={Colors.primary} />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={1}
                style={[
                  styles.networkCard,
                  selectedNetwork === 'public' && styles.networkCardActive
                ]}
                onPress={() => pickServer('public', IP_OPTIONS.public)}
              >
                <View style={styles.iconBox}>
                  <Ionicons name="globe-outline" size={s(24)} color="#333333" />
                </View>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>IP Publique</Text>
                  <Text style={styles.cardIp}>{IP_OPTIONS.public || 'Non défini'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={s(20)} color={Colors.primary} />
              </TouchableOpacity>
            </View>

          </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  // ── Login screen ───────────────────────────────────────────────────────────
  if (!isAuthenticated) {
    return (
      <SafeAreaProvider>
        <LoginScreen
          onLoginSuccess={() => setIsAuthenticated(true)}
          onBackToChangeServer={() => {
            setServerIP(null);
            setServerReady(false);
          }}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <StreamProvider>
          <ConnectionStatusBanner />
          <HiveDataProvider>
            <NavigationContainer>
              <Stack.Navigator
                initialRouteName="RucherList"
                screenOptions={{
                  headerShown: false,
                  animation: 'none'
                }}
              >
                <Stack.Screen name="Overview" component={RuchesOverview} />
                <Stack.Screen name="DetailsRuche" component={VueGlobale} />
                <Stack.Screen name="Intervention" component={InterventionScreen} />
                <Stack.Screen name="RucherList" component={RucherListScreen} />
                <Stack.Screen name="RucherForm" component={RucherFormScreen} />
                <Stack.Screen name="RucherDetail" component={RucherDetailScreen} />
                <Stack.Screen name="ApiculteurList" component={ApiculteurListScreen} />
                <Stack.Screen name="Detection" component={DetectionScreen} options={{ animation: 'slide_from_bottom' }} />
                <Stack.Screen name="FrameAnalysis" component={FrameAnalysisScreen} options={{ animation: 'slide_from_bottom' }} />
              </Stack.Navigator>
            </NavigationContainer>
            <StatusBar style="auto" />
          </HiveDataProvider>
        </StreamProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  errorBox: {
    flex: 1,
    backgroundColor: '#1a0a00',
    padding: 24,
    paddingTop: 60,
  },
  errorTitle: {
    color: '#FFD700',
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  errorMsg: {
    color: '#FF6B6B',
    fontSize: 14,
    marginBottom: 12,
    fontFamily: 'monospace',
  },
  errorStack: {
    color: '#AAA',
    fontSize: 11,
    fontFamily: 'monospace',
  },
  // ── Splash / selection screen ─────────────────────────────────────────────
  splash: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: s(24),
  },
  headerArea: {
    marginTop: s(60),
    alignItems: 'center',
    marginBottom: s(40),
  },
  logo: {
    width: s(128),
    height: s(128),
    resizeMode: 'contain',
    marginBottom: s(12),
  },
  splashTitle: {
    fontSize: s(28),
    fontWeight: 'bold',
    color: Colors.primary,
    marginTop: s(8),
  },
  splashSubtext: {
    fontSize: s(14),
    color: '#888888',
    marginTop: s(4),
  },
  optionsContainer: {
    flex: 1,
    gap: s(16),
  },
  networkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: s(16),
    padding: s(16),
  },
  networkCardActive: {
    borderColor: Colors.primary,
    borderWidth: 2,
    backgroundColor: '#F0FFF8',
  },
  iconBox: {
    width: s(48),
    height: s(48),
    borderRadius: s(12),
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(16),
  },
  cardInfo: {
    flex: 1,
  },
  cardTitle: {
    fontSize: s(16),
    fontWeight: '600',
    color: '#000000',
  },
  cardIp: {
    fontSize: s(13),
    color: '#888888',
    marginTop: s(2),
  },
  bottomArea: {
    marginBottom: s(40),
  },
  manualBtn: {
    backgroundColor: Colors.primary,
    height: s(56),
    borderRadius: s(50),
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  manualBtnText: {
    color: '#000000',
    fontSize: s(16),
    fontWeight: 'bold',
  },
});

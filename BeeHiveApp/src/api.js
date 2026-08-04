import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Read IPs and TLS configuration from environment variables
const PRIVATE_IP = process.env.EXPO_PUBLIC_PRIVATE_IP;
const PUBLIC_IP = process.env.EXPO_PUBLIC_PUBLIC_IP;
const USE_TLS = process.env.EXPO_PUBLIC_USE_TLS === 'true';

let SERVER_IP = null; // Not set until user picks
export let BASE_URL = '';

export const IP_OPTIONS = {
    private: PRIVATE_IP || '',
    public: PUBLIC_IP || '',
};

// In-memory token store (used on Web and as a local cache on Native)
let inMemoryToken = null;
let inMemoryRefreshToken = null;
let onUnauthorizedCallback = null;
let onResetServerCallback = null;

// Persistence keys
const K_JWT = 'beesafe_jwt';
const K_REFRESH = 'beesafe_refresh';

// Low-level secure storage helper (SecureStore on native, localStorage on web).
const secureSet = async (key, value) => {
    if (Platform.OS === 'web') {
        try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch (_) {}
    } else {
        try { value ? await SecureStore.setItemAsync(key, value) : await SecureStore.deleteItemAsync(key); } catch (_) {}
    }
};
const secureGet = async (key) => {
    try {
        return Platform.OS === 'web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
    } catch (_) { return null; }
};

export const setOnUnauthorized = (callback) => {
    onUnauthorizedCallback = callback;
};

export const setOnResetServer = (callback) => {
    onResetServerCallback = callback;
};

export const resetServer = async () => {
    // Switch server only — keep the session token so the user does not have to
    // sign in again when picking a different IP. If the new server rejects the
    // token, the 401 handler will surface the login screen naturally.
    setServerIP(null);
    if (onResetServerCallback) {
        onResetServerCallback();
    }
};

export const logoutAndReset = async () => {
    try { await logout(); } catch (_) {}
    setServerIP(null);
    if (onResetServerCallback) {
        onResetServerCallback();
    }
};

export const setToken = async (token) => {
    inMemoryToken = token;
    if (Platform.OS === 'web') {
        try {
            if (token) {
                localStorage.setItem('beesafe_jwt', token);
            } else {
                localStorage.removeItem('beesafe_jwt');
            }
        } catch (e) {
            console.warn('[LocalStorage] Failed to save/delete token:', e.message);
        }
    } else {
        try {
            if (token) {
                await SecureStore.setItemAsync('beesafe_jwt', token);
            } else {
                await SecureStore.deleteItemAsync('beesafe_jwt');
            }
        } catch (e) {
            console.warn('[SecureStore] Failed to save/delete token:', e.message);
        }
    }
};

export const getToken = async () => {
    if (Platform.OS === 'web') {
        try {
            const stored = localStorage.getItem('beesafe_jwt');
            if (stored) {
                inMemoryToken = stored;
            }
            return inMemoryToken;
        } catch (e) {
            console.warn('[LocalStorage] Failed to retrieve token:', e.message);
            return inMemoryToken;
        }
    }
    try {
        const stored = await SecureStore.getItemAsync('beesafe_jwt');
        if (stored) {
            inMemoryToken = stored;
        }
        return inMemoryToken;
    } catch (e) {
        console.warn('[SecureStore] Failed to retrieve token:', e.message);
        return inMemoryToken;
    }
};

// ── Refresh token storage ──────────────────────────────────────────────────
export const setRefreshToken = async (token) => {
    inMemoryRefreshToken = token;
    await secureSet(K_REFRESH, token);
};

export const getRefreshToken = async () => {
    if (inMemoryRefreshToken) return inMemoryRefreshToken;
    const stored = await secureGet(K_REFRESH);
    if (stored) inMemoryRefreshToken = stored;
    return inMemoryRefreshToken;
};

export const clearToken = async () => {
    inMemoryToken = null;
    inMemoryRefreshToken = null;
    await secureSet(K_JWT, null);
    await secureSet(K_REFRESH, null);
    if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
    }
};

export const setServerIP = (ip) => {
    SERVER_IP = ip;
    const protocol = USE_TLS ? 'https' : 'http';
    BASE_URL = `${protocol}://${ip}:3000/api`;
    console.log(`[Network] Using server: ${ip} (${protocol})`);

    if (Platform.OS === 'web') {
        try {
            if (ip) {
                localStorage.setItem('beesafe_server_ip', ip);
            } else {
                localStorage.removeItem('beesafe_server_ip');
            }
        } catch (e) {
            console.warn('[LocalStorage] Failed to save/delete server IP:', e.message);
        }
    } else {
        if (ip) {
            SecureStore.setItemAsync('beesafe_server_ip', ip).catch((e) => {
                console.warn('[SecureStore] Failed to save server IP:', e.message);
            });
        } else {
            SecureStore.deleteItemAsync('beesafe_server_ip').catch((e) => {
                console.warn('[SecureStore] Failed to delete server IP:', e.message);
            });
        }
    }
};

export const getPersistedServerIP = async () => {
    if (Platform.OS === 'web') {
        try {
            return localStorage.getItem('beesafe_server_ip');
        } catch (e) {
            console.warn('[LocalStorage] Failed to retrieve server IP:', e.message);
            return null;
        }
    }
    try {
        return await SecureStore.getItemAsync('beesafe_server_ip');
    } catch (e) {
        console.warn('[SecureStore] Failed to retrieve server IP:', e.message);
        return null;
    }
};

export const getBaseURL = () => {
    const protocol = USE_TLS ? 'https' : 'http';
    return `${protocol}://${SERVER_IP}:3000`;
};

export const getApiURL = () => {
    const protocol = USE_TLS ? 'https' : 'http';
    return `${protocol}://${SERVER_IP}:3000/api`;
};

export const getCurrentIP = () => SERVER_IP;

/**
 * Exchange the refresh token for a new access token. Deduped: concurrent 401s
 * share a single in-flight refresh instead of stampeding the endpoint.
 * Returns the new access token, or null if refresh failed (→ real logout).
 */
let refreshInFlight = null;
export const refreshAccessToken = async () => {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
        try {
            const refreshToken = await getRefreshToken();
            if (!refreshToken) return null;
            const res = await fetch(`${getApiURL()}/auth/refresh`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken }),
            });
            if (!res.ok) return null;
            const data = await res.json();
            if (data.token) await setToken(data.token);
            if (data.refreshToken) await setRefreshToken(data.refreshToken);
            return data.token || null;
        } catch (_) {
            return null;
        } finally {
            refreshInFlight = null;
        }
    })();
    return refreshInFlight;
};

/**
 * Shared apiFetch wrapper: injects the Bearer token, prefixes the API base URL,
 * and on a 401 tries ONE silent refresh + retry before treating it as a real
 * session expiry (which logs the user out).
 */
export const apiFetch = async (path, options = {}, _retried = false) => {
    if (!SERVER_IP) {
        throw new Error('Aucun serveur sélectionné');
    }

    const token = await getToken();
    const url = path.startsWith('http') ? path : `${getApiURL()}${path.startsWith('/') ? '' : '/'}${path}`;

    const headers = { ...(options.headers || {}) };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
        const response = await fetch(url, { ...options, headers });
        if (response.status === 401 && !_retried) {
            // Access token likely expired — try a silent refresh, then retry once.
            const newToken = await refreshAccessToken();
            if (newToken) {
                return apiFetch(path, options, true);
            }
            console.warn('[Network] 401 and refresh failed — logging out');
            await clearToken();
            throw new Error('Session expirée ou non autorisée');
        }
        if (response.status === 401) {
            await clearToken();
            throw new Error('Session expirée ou non autorisée');
        }
        return response;
    } catch (err) {
        if (err.message === 'Session expirée ou non autorisée') throw err;
        console.warn(`[Network] apiFetch failed for ${url}:`, err.message);
        throw err;
    }
};

/**
 * Login request API call (used on LoginScreen)
 */
export const loginRequest = async (email, password) => {
    if (!SERVER_IP) {
        throw new Error('Veuillez d\'abord sélectionner un serveur.');
    }
    const protocol = USE_TLS ? 'https' : 'http';
    const url = `${protocol}://${SERVER_IP}:3000/api/auth/login`;

    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Identifiants invalides');
    }

    const data = await res.json();
    if (data.token) await setToken(data.token);
    if (data.refreshToken) await setRefreshToken(data.refreshToken);
    return data; // { token, refreshToken, user }
};

/**
 * Log out: revoke the refresh token server-side (best-effort), then clear local
 * tokens. Always resolves so the UI can proceed to the login screen.
 */
export const logout = async () => {
    try {
        const refreshToken = await getRefreshToken();
        if (refreshToken && SERVER_IP) {
            await fetch(`${getApiURL()}/auth/logout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ refreshToken }),
            }).catch(() => {});
        }
    } finally {
        await clearToken();
    }
};

/** Fetch the current authenticated user (id, role, displayName, …). */
export const fetchMe = async () => {
    const res = await apiFetch('/me');
    if (!res.ok) throw new Error('Impossible de charger le profil');
    const data = await res.json();
    return data.user;
};

// ── Invitation onboarding (public — the invitee is not logged in yet) ──────────

/** Validate an invitation code before showing the accept form. */
export const validateInvite = async (token) => {
    if (!SERVER_IP) throw new Error('Veuillez d\'abord sélectionner un serveur.');
    const res = await fetch(`${getApiURL()}/invitations/validate/${encodeURIComponent(token)}`);
    return res.json(); // { valid, email, invitedBy, apiaryCount, ... }
};

/** Accept an invitation: set your own password, activate + auto-login. */
export const acceptInvite = async ({ token, password, nom, prenom }) => {
    if (!SERVER_IP) throw new Error('Veuillez d\'abord sélectionner un serveur.');
    const res = await fetch(`${getApiURL()}/invitations/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, nom, prenom }),
    });
    if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.message || 'Échec de l\'activation du compte');
    }
    const data = await res.json();
    if (data.token) await setToken(data.token);
    if (data.refreshToken) await setRefreshToken(data.refreshToken);
    return data; // { token, refreshToken, user }
};

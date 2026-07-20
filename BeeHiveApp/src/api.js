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
let onUnauthorizedCallback = null;
let onResetServerCallback = null;

export const setOnUnauthorized = (callback) => {
    onUnauthorizedCallback = callback;
};

export const setOnResetServer = (callback) => {
    onResetServerCallback = callback;
};

export const resetServer = async () => {
    await setToken(null);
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

export const clearToken = async () => {
    inMemoryToken = null;
    if (Platform.OS === 'web') {
        try {
            localStorage.removeItem('beesafe_jwt');
        } catch (e) {
            console.warn('[LocalStorage] Failed to clear token:', e.message);
        }
    } else {
        try {
            await SecureStore.deleteItemAsync('beesafe_jwt');
        } catch (e) {
            console.warn('[SecureStore] Failed to clear token:', e.message);
        }
    }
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
 * Shared apiFetch wrapper that automatically injects the Bearer token,
 * prefixes with the API base URL, and handles 401 unauthorized errors.
 */
export const apiFetch = async (path, options = {}) => {
    if (!SERVER_IP) {
        throw new Error('Aucun serveur sélectionné');
    }

    const token = await getToken();
    const url = path.startsWith('http') ? path : `${getApiURL()}${path.startsWith('/') ? '' : '/'}${path}`;

    const headers = {
        ...(options.headers || {}),
    };

    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const fetchOptions = {
        ...options,
        headers,
    };

    try {
        const response = await fetch(url, fetchOptions);
        if (response.status === 401) {
            console.warn('[Network] 401 Unauthorized detected inside apiFetch');
            await clearToken();
            throw new Error('Session expirée ou non autorisée');
        }
        return response;
    } catch (err) {
        if (err.message === 'Session expirée ou non autorisée') {
            throw err;
        }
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
    if (data.token) {
        await setToken(data.token);
    }
    return data;
};

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { getBaseURL, apiFetch } from '../src/api';

// ─────────────────────────────────────────────────────────────────────────────
//  StreamContext  (formerly MqttContext)
//
//  Single centralized SSE connection at app root.
//  Consumes GET /api/stream/batches via expo/fetch (true ReadableStream on
//  Hermes) and exposes live hive data through useHiveStream().
// ─────────────────────────────────────────────────────────────────────────────

const StreamContext = createContext();

const PREDICTION_MAP = {
    0: 'Active',
    1: 'Missing Queen',
    2: 'Queen Hatching',
    3: 'Pre Swarm',
    4: 'Swarm'
};

// ── Reconnect constants ──────────────────────────────────────────────────────
const BASE_RETRY_MS    = 2000;
const MAX_RETRY_MS     = 30000;
const MAX_RETRY_COUNT  = 10;
const FLUSH_INTERVAL   = 750;   // ms — batch buffer flush rate

let API_ROOT = '';

// ── Helpers ──────────────────────────────────────────────────────────────────

function parseSafeDate(dateStr) {
    if (!dateStr) return Date.now();
    if (typeof dateStr === 'number') return dateStr;
    let parsed = new Date(dateStr).getTime();
    if (!isNaN(parsed)) return parsed;
    if (typeof dateStr === 'string') {
        const isoStr = dateStr.replace(' ', 'T');
        parsed = new Date(isoStr).getTime();
        if (!isNaN(parsed)) return parsed;
    }
    return Date.now();
}

/** Compute exponential backoff delay, capped at MAX_RETRY_MS. */
function backoffDelay(attempt) {
    return Math.min(BASE_RETRY_MS * Math.pow(2, attempt), MAX_RETRY_MS);
}

// ── React-Native SSE reader (expo/fetch with true ReadableStream) ────────────
//
// expo/fetch (SDK 52+) provides a real ReadableStream body on Hermes,
// enabling progressive chunk-by-chunk reading — unlike the global RN fetch
// which silently buffers the full response before parsing.
//
// Returns an object with a `close()` method that aborts the connection.

function connectSSEStream(url, onBatch, onConnected, onError) {
    const controller = new AbortController();
    let buffer = '';

    (async () => {
        try {
            console.log('[SSE] Connecting to', url);
            const response = await expoFetch(url, {
                signal: controller.signal,
                headers: { Accept: 'text/event-stream' },
            });

            if (!response.ok) {
                throw new Error(`SSE HTTP ${response.status}`);
            }

            // Notify caller that the connection is live
            if (onConnected) onConnected();

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');

            let eventType = '';
            let dataLines = [];

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });

                // Split on newlines; keep incomplete last chunk in buffer
                const lines = buffer.split('\n');
                buffer = lines.pop(); // last element may be incomplete

                for (const raw of lines) {
                    const line = raw.trimEnd();

                    if (line === '') {
                        // Empty line → dispatch event if we have data
                        if (dataLines.length > 0) {
                            const data = dataLines.join('\n');
                            if (eventType === 'batch') {
                                try {
                                    onBatch(JSON.parse(data));
                                } catch (parseErr) {
                                    console.error('[SSE] JSON parse error:', parseErr);
                                }
                            }
                        }
                        // Reset for next event
                        eventType = '';
                        dataLines = [];
                    } else if (line.startsWith('event:')) {
                        eventType = line.slice(6).trim();
                    } else if (line.startsWith('data:')) {
                        dataLines.push(line.slice(5).trim());
                    }
                    // Ignore comment lines (starting with ':')
                }
            }

            // If the stream ends gracefully (server closed), treat as error to trigger reconnect
            throw new Error('SSE stream ended');
        } catch (err) {
            if (err.name === 'AbortError') {
                console.log('[SSE] Stream closed (aborted)');
            } else {
                console.warn('[SSE] Stream error:', err.message);
                if (onError) onError(err);
            }
        }
    })();

    return { close: () => controller.abort() };
}

// ─────────────────────────────────────────────────────────────────────────────
//  StreamProvider
// ─────────────────────────────────────────────────────────────────────────────

export function StreamProvider({ children }) {
    const [hiveData, setHiveData]   = useState({});
    const [status, setStatus]       = useState('initializing'); // initializing | connecting | connected | reconnecting | failed
    const [isReady, setIsReady]     = useState(false);

    const sseHandle     = useRef(null);
    const retryCount    = useRef(0);
    const retryTimer    = useRef(null);
    const batchQueue    = useRef([]);   // incoming batches buffered here
    const flushTimer    = useRef(null);
    const appState      = useRef(AppState.currentState);
    const isReadyRef    = useRef(false);

    // Keep a ref in sync so callbacks don't capture stale isReady
    useEffect(() => {
        isReadyRef.current = isReady;
    }, [isReady]);

    // ── Resolve API_ROOT once ────────────────────────────────────────────────
    useEffect(() => {
        API_ROOT = getBaseURL();
        setIsReady(true);
    }, []);

    // ── Apply a single batch to the node data object (pure, no setState) ─────
    const applyBatch = useCallback((nodeData, batch, source) => {
        const count = batch.count || batch.measurements?.length || 0;
        const receivedAt = (source === 'SSE') ? Date.now() : parseSafeDate(batch.receivedAt);

        // Top-level radio fields
        nodeData.rssi = {
            current: batch.rssi ?? '--',
            history: [
                ...(nodeData.rssi?.history || []),
                { value: batch.rssi, ts: receivedAt }
            ].slice(-100)
        };
        nodeData.snr = {
            current: batch.snr ?? '--',
            history: [
                ...(nodeData.snr?.history || []),
                { value: batch.snr, ts: receivedAt }
            ].slice(-100)
        };

        // Per-measurement fields
        const fields = ['temperature', 'humidity', 'weight', 'prediction'];
        if (batch.measurements && Array.isArray(batch.measurements)) {
            batch.measurements.forEach((m, i) => {
                const ts = receivedAt - (count - 1 - i) * 5000;
                fields.forEach(field => {
                    if (!nodeData[field]) {
                        nodeData[field] = { current: '--', history: [] };
                    }

                    let value;
                    if (field === 'prediction') {
                        value = PREDICTION_MAP[m.prediction] ?? 'Unknown';
                    } else if (field === 'weight') {
                        value = parseFloat((m.weight / 1000).toFixed(2));
                    } else {
                        value = m[field];
                    }

                    if (field !== 'prediction') {
                        nodeData[field].history = [
                            ...nodeData[field].history,
                            { value, ts }
                        ].slice(-100);
                    }

                    if (i === batch.measurements.length - 1) {
                        nodeData[field].current = value;
                    }
                });
            });
        }

        nodeData.lastUpdated = receivedAt;
        return nodeData;
    }, []);

    // ── Flush the batch buffer into state (called every FLUSH_INTERVAL) ──────
    const flushBatchQueue = useCallback(() => {
        if (batchQueue.current.length === 0) return;

        // Drain the queue
        const batches = batchQueue.current.splice(0);

        setHiveData(prev => {
            const next = { ...prev };
            for (const { batch, source } of batches) {
                const nodeId = (batch.nodeId || batch.node_id)?.toString();
                if (!nodeId) continue;
                next[nodeId] = applyBatch({ ...(next[nodeId] || {}) }, batch, source);
            }
            return next;
        });

        if (batches.length > 1) {
            console.log(`[SSE] Flushed ${batches.length} buffered batches`);
        }
    }, [applyBatch]);

    // ── Start / stop the flush interval ──────────────────────────────────────
    const startFlushing = useCallback(() => {
        if (flushTimer.current) return;
        flushTimer.current = setInterval(flushBatchQueue, FLUSH_INTERVAL);
    }, [flushBatchQueue]);

    const stopFlushing = useCallback(() => {
        if (flushTimer.current) {
            clearInterval(flushTimer.current);
            flushTimer.current = null;
        }
        // Flush any remaining items
        flushBatchQueue();
    }, [flushBatchQueue]);

    // ── Process a single batch (push to buffer) ──────────────────────────────
    const enqueueBatch = useCallback((batch, source = 'SSE') => {
        try {
            const nodeId = (batch.nodeId || batch.node_id)?.toString();
            if (!nodeId) return;
            batchQueue.current.push({ batch, source });
        } catch (e) {
            console.error(`[${source}] Batch enqueue error:`, e);
        }
    }, []);

    // ── Process a batch synchronously (for DB seeding — no throttle) ─────────
    const processBatchImmediate = useCallback((batch, source = 'DB') => {
        try {
            const nodeId = (batch.nodeId || batch.node_id)?.toString();
            if (!nodeId) return;

            setHiveData(prev => {
                const nodeData = { ...(prev[nodeId] || {}) };
                return {
                    ...prev,
                    [nodeId]: applyBatch(nodeData, batch, source)
                };
            });
        } catch (e) {
            console.error(`[${source}] Batch process error:`, e);
        }
    }, [applyBatch]);

    // ── Historical seed from DB ──────────────────────────────────────────────
    const seedFromDB = useCallback(async (nodeId) => {
        try {
            const response = await apiFetch(`/batches?nodeId=${nodeId}&limit=50`);
            const data = await response.json();

            if (data && data.length > 0) {
                const chronological = [...data].reverse();

                setHiveData(prev => {
                    const nodeData = { ...(prev[nodeId] || {}) };

                    chronological.forEach(batch => {
                        const count = batch.count || batch.measurements?.length || 0;
                        const receivedAt = parseSafeDate(batch.receivedAt);

                        nodeData.rssi = {
                            current: batch.rssi ?? '--',
                            history: [...(nodeData.rssi?.history || []), { value: batch.rssi, ts: receivedAt }].slice(-100)
                        };
                        nodeData.snr = {
                            current: batch.snr ?? '--',
                            history: [...(nodeData.snr?.history || []), { value: batch.snr, ts: receivedAt }].slice(-100)
                        };

                        const fields = ['temperature', 'humidity', 'weight', 'prediction'];
                        if (batch.measurements && Array.isArray(batch.measurements)) {
                            batch.measurements.forEach((m, i) => {
                                const ts = receivedAt - (count - 1 - i) * 5000;
                                fields.forEach(field => {
                                    if (!nodeData[field]) nodeData[field] = { current: '--', history: [] };

                                    let value;
                                    if (field === 'prediction') value = PREDICTION_MAP[m.prediction] ?? 'Unknown';
                                    else if (field === 'weight') value = parseFloat((m.weight / 1000).toFixed(2));
                                    else value = m[field];

                                    if (field !== 'prediction') {
                                        nodeData[field].history = [...nodeData[field].history, { value, ts }].slice(-100);
                                    }
                                    if (i === batch.measurements.length - 1) nodeData[field].current = value;
                                });
                            });
                        }
                        nodeData.lastUpdated = receivedAt;
                    });

                    return { ...prev, [nodeId]: nodeData };
                });
                console.log(`[DB] Seeded ${chronological.length} batches for nodeId ${nodeId}`);
            }
        } catch (err) {
            console.warn(`[DB] Seed failed for nodeId ${nodeId}:`, err.message);
        }
    }, []);

    const openSSE = useCallback(async () => {
        // Close any existing connection
        if (sseHandle.current) {
            sseHandle.current.close();
            sseHandle.current = null;
        }

        if (retryCount.current > 0) {
            setStatus('reconnecting');
        } else {
            setStatus('connecting');
        }

        const { getToken } = require('../src/api');
        const token = await getToken();
        const sseUrl = `${API_ROOT}/api/stream/batches${token ? `?token=${encodeURIComponent(token)}` : ''}`;

        const handle = connectSSEStream(
            sseUrl,
            // onBatch — push to throttle buffer
            (batch) => enqueueBatch(batch, 'SSE'),
            // onConnected — reset retry count, update status
            () => {
                retryCount.current = 0;
                setStatus('connected');
                console.log('[SSE] Connected');
            },
            // onError — reconnect with backoff
            (err) => {
                if (err && err.message && err.message.includes('401')) {
                    console.error('[SSE] Unauthorized stream connection (401) — halting reconnect and logging out');
                    setStatus('failed');
                    const { clearToken } = require('../src/api');
                    clearToken();
                    return;
                }

                retryCount.current += 1;
                if (retryCount.current > MAX_RETRY_COUNT) {
                    console.error(`[SSE] Max retries (${MAX_RETRY_COUNT}) exceeded — giving up`);
                    setStatus('failed');
                    return;
                }

                const delay = backoffDelay(retryCount.current - 1);
                console.warn(`[SSE] Reconnecting in ${delay}ms (attempt ${retryCount.current}/${MAX_RETRY_COUNT})…`);
                setStatus('reconnecting');

                retryTimer.current = setTimeout(() => {
                    retryTimer.current = null;
                    openSSE();
                }, delay);
            }
        );

        sseHandle.current = handle;
    }, [enqueueBatch]);

    // ── Close SSE connection ─────────────────────────────────────────────────
    const closeSSE = useCallback(() => {
        if (retryTimer.current) {
            clearTimeout(retryTimer.current);
            retryTimer.current = null;
        }
        if (sseHandle.current) {
            sseHandle.current.close();
            sseHandle.current = null;
        }
    }, []);

    // ── Manual retry (exposed to UI) ─────────────────────────────────────────
    const retryConnection = useCallback(() => {
        retryCount.current = 0;
        openSSE();
    }, [openSSE]);

    // ── AppState: close on background, reopen on active ──────────────────────
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (nextAppState) => {
            const wasActive = appState.current === 'active';
            const isActive = nextAppState === 'active';
            appState.current = nextAppState;

            if (!isReadyRef.current) return;

            if (wasActive && !isActive) {
                // Going to background → close SSE and stop flushing
                console.log('[SSE] App backgrounded — closing stream');
                closeSSE();
                stopFlushing();
            } else if (!wasActive && isActive) {
                // Coming back to foreground → reopen
                console.log('[SSE] App foregrounded — reopening stream');
                retryCount.current = 0; // fresh start
                startFlushing();
                openSSE();
            }
        });

        return () => subscription.remove();
    }, [closeSSE, openSSE, startFlushing, stopFlushing]);

    // ── Main effect: seed + SSE ──────────────────────────────────────────────
    useEffect(() => {
        if (!isReady) return;

        // Start the batch flush interval
        startFlushing();

        // Seed known hives from DB, then open SSE stream
        apiFetch('/ruches/overview')
            .then(res => res.json())
            .then(ruches => {
                ruches.forEach(r => {
                    if (r.nodeId) seedFromDB(r.nodeId);
                });
            })
            .catch(err => console.warn('[DB] Could not fetch ruches for seeding:', err.message))
            .finally(() => {
                // Open SSE regardless of whether seeding succeeded
                openSSE();
            });

        return () => {
            closeSSE();
            stopFlushing();
        };
    }, [isReady, openSSE, closeSSE, seedFromDB, startFlushing, stopFlushing]);

    return (
        <StreamContext.Provider value={{ hiveData, status, retryConnection }}>
            {children}
        </StreamContext.Provider>
    );
}

// ── Hooks ────────────────────────────────────────────────────────────────────

/** Primary hook — use this in new code. */
export function useHiveStream() {
    const context = useContext(StreamContext);
    if (!context) {
        throw new Error('useHiveStream must be used within a StreamProvider');
    }
    return context;
}

// ── Backward-compatible aliases (deprecated) ─────────────────────────────────

/** @deprecated Use StreamProvider instead. */
export const MqttProvider = StreamProvider;

/** @deprecated Use useHiveStream instead. */
export const useMqtt = useHiveStream;

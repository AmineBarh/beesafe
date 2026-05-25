import React, { createContext, useContext, useState, useEffect } from 'react';
import { connectMqtt, subscribe, disconnectMqtt } from '../services/mqttClient';
import { getBaseURL, getMQTTURL } from '../src/api';

const MqttContext = createContext();

const PREDICTION_MAP = {
    0: 'Active',
    1: 'Missing Queen',
    2: 'Queen Hatching',
    3: 'Pre Swarm',
    4: 'Swarm'
};

// We'll update these inside the provider since they are now dynamic
let API_ROOT = '';
let MQTT_WS = '';

export function MqttProvider({ children }) {
    const [hiveData, setHiveData] = useState({});
    const [status, setStatus] = useState('initializing');
    const [isReady, setIsReady] = useState(false);

    useEffect(() => {
        API_ROOT = getBaseURL();
        MQTT_WS = getMQTTURL();
        setIsReady(true);
    }, []);

    const processBatch = (batch, source = 'MQTT') => {
        try {
            const nodeId = (batch.nodeId || batch.node_id)?.toString();
            if (!nodeId) return;

            const count = batch.count || batch.measurements?.length || 0;
            const receivedAt = batch.receivedAt ? new Date(batch.receivedAt).getTime() : Date.now();

            setHiveData(prev => {
                const nodeData = { ...(prev[nodeId] || {}) };

                // --- Top-level fields (rssi, snr) ---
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

                // --- Per-measurement fields ---
                const fields = ['temperature', 'humidity', 'weight', 'prediction'];

                if (batch.measurements && Array.isArray(batch.measurements)) {
                    batch.measurements.forEach((m, i) => {
                        // Estimate timestamp for historical points (approx 60s apart)
                        const ts = receivedAt - (count - 1 - i) * 60000;

                        fields.forEach(field => {
                            if (!nodeData[field]) {
                                nodeData[field] = { current: '--', history: [] };
                            }

                            let value;
                            if (field === 'prediction') {
                                value = PREDICTION_MAP[m.prediction] ?? 'Unknown';
                            } else if (field === 'weight') {
                                // DB stores grams, MQTT might too. Logic: grams → KG
                                value = parseFloat((m.weight / 1000).toFixed(2));
                            } else {
                                value = m[field];
                            }

                            // Don't push prediction to history as Sparkline doesn't use it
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

                return {
                    ...prev,
                    [nodeId]: {
                        ...nodeData,
                        lastUpdated: receivedAt
                    }
                };
            });
            
            if (source === 'DB') {
                console.log(`[DB] Seeded nodeId ${nodeId} with ${count} measurements`);
            }
        } catch (e) {
            console.error(`[${source}] Batch process error:`, e);
        }
    };

    const seedFromDB = async (nodeId) => {
        try {
            const url = `${API_ROOT}/api/batches?nodeId=${nodeId}&limit=50`;
            const response = await fetch(url);
            const data = await response.json();
            
            if (data && data.length > 0) {
                // Sort batches by time ASC (oldest first)
                const chronological = [...data].reverse();
                
                setHiveData(prev => {
                    const nodeData = { ...(prev[nodeId] || {}) };
                    
                    chronological.forEach(batch => {
                        const count = batch.count || batch.measurements?.length || 0;
                        const receivedAt = batch.receivedAt ? new Date(batch.receivedAt).getTime() : Date.now();
                        
                        // Update RSSI/SNR
                        nodeData.rssi = {
                            current: batch.rssi ?? '--',
                            history: [...(nodeData.rssi?.history || []), { value: batch.rssi, ts: receivedAt }].slice(-100)
                        };
                        nodeData.snr = {
                            current: batch.snr ?? '--',
                            history: [...(nodeData.snr?.history || []), { value: batch.snr, ts: receivedAt }].slice(-100)
                        };

                        // Update Measurements
                        const fields = ['temperature', 'humidity', 'weight', 'prediction'];
                        if (batch.measurements && Array.isArray(batch.measurements)) {
                            batch.measurements.forEach((m, i) => {
                                const ts = receivedAt - (count - 1 - i) * 60000;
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
                console.log(`[DB] Successfully seeded ${chronological.length} batches for nodeId ${nodeId}`);
            }
        } catch (err) {
            console.warn(`[DB] Seed failed for nodeId ${nodeId}:`, err.message);
        }
    };

    useEffect(() => {
        if (!isReady) return;

        const handleMessage = (topic, payload) => {
            try {
                const batch = JSON.parse(payload);
                console.log(`[MQTT] Received batch from ${topic}:`, batch);
                processBatch(batch, 'MQTT');
            } catch (e) {
                console.error('[MQTT] Parse error for payload:', payload, e);
            }
        };

        const client = connectMqtt(MQTT_WS, handleMessage);

        if (client.connected) {
            setStatus('connected');
            subscribe('ruche/node/+/batch');
        }

        client.on('connect', () => {
            setStatus('connected');
            subscribe('ruche/node/+/batch');
        });

        // Seed known ruches as soon as the provider mounts
        // This ensures data is ready even if MQTT is still connecting
        fetch(`${API_ROOT}/api/ruches/overview`)
            .then(res => res.json())
            .then(ruches => {
                ruches.forEach(r => {
                    if (r.nodeId) seedFromDB(r.nodeId);
                });
            })
            .catch(err => console.warn('[DB] Could not fetch ruches for seeding:', err.message));

        client.on('offline', () => {
            setStatus('disconnected');
        });

        return () => {
            disconnectMqtt();
        };
    }, [isReady]);

    return (
        <MqttContext.Provider value={{ hiveData, status }}>
            {children}
        </MqttContext.Provider>
    );
}

export function useMqtt() {
    const context = useContext(MqttContext);
    if (!context) {
        throw new Error('useMqtt must be used within an MqttProvider');
    }
    return context;
}

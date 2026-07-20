const Ruche = require('../models/Ruche');
const Mesure = require('../models/Mesure');
const Batch = require('../models/Batch');
const batchEmitter = require('./batchEmitter');

const PREDICTION_MAP = {
    0: "Normal",
    1: "Reine manquante",
    2: "Naissance de reine",
    3: "Pré-essaimage",
    4: "Essaimage"
};

/**
 * Starts the MQTT ingestion service.
 * @param {Object} mqttClient - The connected MQTT client instance.
 */
const startMqttIngestion = (mqttClient) => {
    console.log('Starting MQTT Ingestion Service...');

    // Subscribe to wildcard topic for batch messages
    const topic = 'ruche/node/+/batch';
    mqttClient.subscribe(topic, (err) => {
        if (err) {
            console.error(`[MQTT] Subscription error for ${topic}:`, err.message);
        } else {
            console.log(`[MQTT] Subscribed to ${topic}`);
        }
    });

    mqttClient.on('message', async (receivedTopic, message) => {
        if (!receivedTopic.endsWith('/batch')) return;

        try {
            const payload = JSON.parse(message.toString());
            
            // Extract nodeId (can be node_id or nodeId)
            const nodeIdRaw = payload.node_id || payload.nodeId;
            const measurements = payload.measurements;

            if (!nodeIdRaw || !Array.isArray(measurements)) {
                console.warn('[MQTT] Invalid payload structure (missing nodeId or measurements):', payload);
                return;
            }

            const nodeIdNum = Number(nodeIdRaw);

            // Find the corresponding Ruche
            const ruche = await Ruche.findOne({ nodeId: nodeIdNum });

            if (!ruche) {
                console.warn(`[MQTT] No Ruche found for nodeId: ${nodeIdNum}. Batch ignored.`);
                return;
            }

            // Build Mesure documents
            const now = new Date();
            const measurementsLength = measurements.length;
            const measurementsToInsert = measurements.map((m, i) => {
                // Ignore hardware clock entirely. Use server reception time.
                // Assuming measurements are chronological, the last measurement is 'now'.
                // Each preceding measurement is offset by 5 seconds (5000 ms) back in time.
                const offsetMs = (measurementsLength - 1 - i) * 5000;
                const date = new Date(now.getTime() - offsetMs);

                return {
                    rucheId: ruche._id,
                    nodeId: String(nodeIdRaw),
                    temperature: m.temperature,
                    humidity: m.humidity,
                    weight: m.weight,
                    rssi: payload.rssi,
                    snr: payload.snr,
                    prediction: PREDICTION_MAP[m.prediction] ?? String(m.prediction),
                    timestamp: date
                };
            });

            if (measurementsToInsert.length > 0) {
                await Mesure.insertMany(measurementsToInsert);
                
                // ALSO save the full batch for the seeding API
                const savedBatch = await Batch.create({
                    rucheId: ruche._id,
                    nodeId: String(nodeIdRaw),
                    rssi: payload.rssi,
                    snr: payload.snr,
                    count: payload.count,
                    received_at: payload.received_at,
                    received_time: payload.received_time,
                    measurements: measurements,
                    receivedAt: new Date()
                });

                console.log(`[MQTT] Successfully inserted batch and ${measurementsToInsert.length} measurements for nodeId ${nodeIdNum}`);

                // 🔴 Push to SSE clients in real-time — fires the moment data lands in the DB
                batchEmitter.emit('new_batch', savedBatch.toObject());
            }

        } catch (error) {
            console.error('[MQTT] Error processing batch message:', error.message);
        }
    });
};

module.exports = { startMqttIngestion };

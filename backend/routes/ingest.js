const express = require('express');
const router = express.Router();
const Ruche = require('../models/Ruche');
const Batch = require('../models/Batch');
const Mesure = require('../models/Mesure');
const apiKeyAuth = require('../middleware/apiKeyAuth');
const batchEmitter = require('../services/batchEmitter');

const PREDICTION_MAP = {
    0: "Normal",
    1: "Reine manquante",
    2: "Naissance de reine",
    3: "Pré-essaimage",
    4: "Essaimage"
};

// POST /api/ingest/batch
// Protected by API key — only the ESP32 gateway should call this
router.post('/batch', apiKeyAuth, async (req, res) => {
    try {
        const payload = req.body;
        const nodeIdRaw = payload.node_id || payload.nodeId;
        const measurements = payload.measurements;

        // Basic validation
        if (!nodeIdRaw || !Array.isArray(measurements)) {
            return res.status(400).json({ error: 'Invalid payload: nodeId and measurements array required' });
        }

        // Find associated Ruche by nodeId (numeric)
        const nodeIdNum = Number(nodeIdRaw);
        const ruche = await Ruche.findOne({ nodeId: nodeIdNum });

        if (!ruche) {
            console.warn(`[HTTP ingest] Node ID ${nodeIdNum} not found in database`);
            return res.status(404).json({ error: `No Ruche found for nodeId ${nodeIdNum}` });
        }

        // 1. Build and insert Mesure documents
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
        }

        // 2. Create ONE Batch document with all fields
        const batch = await Batch.create({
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

        console.log(`[HTTP] Batch and ${measurementsToInsert.length} measurements insérés (node ${nodeIdNum})`);

        // Push to SSE clients in real-time — fires the moment data lands in the DB
        batchEmitter.emit('new_batch', batch.toObject());

        return res.status(201).json({
            batchId: batch._id,
            count: payload.count
        });

    } catch (err) {
        console.error('[HTTP ingest] Error:', err.message);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
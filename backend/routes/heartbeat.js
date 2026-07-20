const express = require('express');
const router = express.Router();
const apiKeyAuth = require('../middleware/apiKeyAuth');

// In-memory heartbeat tracker (per nodeId)
const heartbeats = {};

/**
 * POST /api/heartbeat
 * Called by the gateway to signal it's alive.
 * Body: { "nodeId": 1 } (optional — defaults to "gateway")
 */
router.post('/', apiKeyAuth, (req, res) => {
    const id = req.body.nodeId ? String(req.body.nodeId) : 'gateway';
    heartbeats[id] = {
        lastSeen: new Date(),
        ip: req.ip
    };
    console.log(`[HEARTBEAT] ${id} alive from ${req.ip}`);
    res.json({ status: 'ok', id, lastSeen: heartbeats[id].lastSeen });
});

/**
 * GET /api/heartbeat
 * Returns all known heartbeat statuses (for debugging / dashboard).
 */
router.get('/', (req, res) => {
    const now = Date.now();
    const result = {};

    for (const [id, data] of Object.entries(heartbeats)) {
        const ageMs = now - new Date(data.lastSeen).getTime();
        result[id] = {
            lastSeen: data.lastSeen,
            agoMinutes: Math.round(ageMs / 60000),
            status: ageMs < 15 * 60 * 1000 ? 'online' : 'offline',
            ip: data.ip
        };
    }

    res.json(result);
});

/**
 * Start the heartbeat monitor.
 * Checks every 10 minutes if any known device has gone silent for 15+ minutes.
 * If SMTP is configured in .env, sends an alert email.
 */
function startHeartbeatMonitor() {
    const CHECK_INTERVAL = 10 * 60 * 1000; // 10 minutes
    const STALE_THRESHOLD = 15 * 60 * 1000; // 15 minutes

    setInterval(() => {
        const now = Date.now();

        for (const [id, data] of Object.entries(heartbeats)) {
            const ageMs = now - new Date(data.lastSeen).getTime();

            if (ageMs > STALE_THRESHOLD) {
                const agoMin = Math.round(ageMs / 60000);
                console.warn(`[HEARTBEAT] WARNING: ${id} last seen ${agoMin} minutes ago!`);

                // Optional: send alert email if SMTP is configured
                if (process.env.SMTP_HOST && process.env.ALERT_EMAIL) {
                    sendAlertEmail(id, agoMin).catch(err => {
                        console.error('[HEARTBEAT] Email alert failed:', err.message);
                    });
                }
            }
        }
    }, CHECK_INTERVAL);

    console.log('[HEARTBEAT] Monitor started (check every 10min, alert after 15min)');
}

/**
 * Send an alert email via Nodemailer.
 * Requires: npm install nodemailer (only if email alerts are desired)
 */
async function sendAlertEmail(deviceId, agoMinutes) {
    try {
        const nodemailer = require('nodemailer');

        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT) || 587,
            secure: false,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            }
        });

        await transporter.sendMail({
            from: process.env.SMTP_USER,
            to: process.env.ALERT_EMAIL,
            subject: `[BeeSafe] Alerte: ${deviceId} hors ligne`,
            text: `Le dispositif "${deviceId}" n'a pas envoyé de signal depuis ${agoMinutes} minutes.\n\nDernière activité: ${heartbeats[deviceId]?.lastSeen}\nIP: ${heartbeats[deviceId]?.ip}\n\n— BeeSafe Monitoring`
        });

        console.log(`[HEARTBEAT] Alert email sent to ${process.env.ALERT_EMAIL}`);
    } catch (err) {
        // nodemailer not installed — just log
        if (err.code === 'MODULE_NOT_FOUND') {
            console.warn('[HEARTBEAT] nodemailer not installed — skipping email alert');
        } else {
            throw err;
        }
    }
}

module.exports = { router, startHeartbeatMonitor };

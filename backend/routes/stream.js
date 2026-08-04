/**
 * GET /api/stream/batches
 *
 * Server-Sent Events endpoint.
 *
 * The client opens ONE long-lived HTTP connection.
 * Every time a new batch is saved to MongoDB (via MQTT ingestion),
 * this route forwards the batch JSON to every connected client
 * with zero additional latency — the moment data hits the DB,
 * the mobile app sees it.
 *
 * Query params:
 *   nodeId  (optional) – if provided, only batches for that node are streamed
 */
const express = require('express');
const router = express.Router();
const batchEmitter = require('../services/batchEmitter');
const { visibleNodeIds } = require('../services/authz');

router.get('/batches', async (req, res) => {
    const { nodeId } = req.query;

    // Scope the live feed to the hives this user may see. Super-admin sees all
    // (allowed = null). Computed once at connect time.
    let allowed = null;
    if (req.user.role !== 'SUPER_ADMIN') {
        allowed = new Set(await visibleNodeIds(req.user));
        if (nodeId && !allowed.has(String(nodeId))) {
            return res.status(403).json({ error: 'Accès refusé' });
        }
    }

    // ── SSE headers ─────────────────────────────────────────────────────────
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');      // disable nginx buffering
    res.setHeader('Content-Encoding', 'identity');  // prevent proxy compression
    res.flushHeaders();

    let alive = true;

    /** Safe write — cleans up if the socket is dead. */
    const safeWrite = (chunk) => {
        if (!alive) return false;
        try {
            return res.write(chunk);
        } catch (err) {
            console.warn('[SSE] Write failed, cleaning up:', err.message);
            cleanup();
            return false;
        }
    };

    // Send an initial keepalive comment so the client knows the connection is live
    safeWrite(': connected\n\n');

    // ── Keepalive ping every 25 s ────────────────────────────────────────────
    const ping = setInterval(() => {
        safeWrite(': ping\n\n');
    }, 25000);

    // ── Batch handler ────────────────────────────────────────────────────────
    const onBatch = (batch) => {
        // Enforce per-user visibility (unless super-admin).
        if (allowed && !allowed.has(String(batch.nodeId))) return;
        // Filter by nodeId if the client requested it
        if (nodeId && String(batch.nodeId) !== String(nodeId)) return;

        try {
            const data = JSON.stringify(batch);
            safeWrite(`event: batch\ndata: ${data}\n\n`);
        } catch (err) {
            console.error('[SSE] Serialisation error:', err.message);
        }
    };

    batchEmitter.on('new_batch', onBatch);

    // ── Cleanup on disconnect ────────────────────────────────────────────────
    const cleanup = () => {
        if (!alive) return; // already cleaned up
        alive = false;
        clearInterval(ping);
        batchEmitter.off('new_batch', onBatch);
        console.log(`[SSE] Client disconnected (nodeId filter: ${nodeId || 'none'})`);
    };

    req.on('close', cleanup);
});

module.exports = router;

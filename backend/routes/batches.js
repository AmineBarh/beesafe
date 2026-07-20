const express = require('express');
const router = express.Router();
const Batch = require('../models/Batch');

// GET /api/batches?nodeId=1&limit=50&from=<ISO timestamp>&lean=true
// `from`  – only return batches receivedAt >= this date (for Day/Week/Month filters)
// `limit` – capped at 200 to avoid runaway queries
// `lean`  – if "true", exclude the heavy measurements[] array (for rssi/snr only use-cases)
router.get('/', async (req, res) => {
  try {
    const { nodeId, limit = 50, from, lean: leanParam } = req.query;
    const query = nodeId ? { nodeId: String(nodeId) } : {};

    if (from) {
      const fromDate = new Date(from);
      if (!isNaN(fromDate.getTime())) {
        query.receivedAt = { $gte: fromDate };
      }
    }

    const cap = Math.min(Number(limit), 200);

    // Build projection: exclude measurements[] when lean mode is requested
    const projection = leanParam === 'true'
      ? { measurements: 0 }
      : {};

    const batches = await Batch.find(query, projection)
      .sort({ receivedAt: -1 })
      .limit(cap);
    res.json(batches);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;


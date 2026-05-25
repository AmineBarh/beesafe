const express = require('express');
const router = express.Router();
const Batch = require('../models/Batch');

// GET /api/batches?nodeId=1&limit=1
router.get('/', async (req, res) => {
  try {
    const { nodeId, limit = 10 } = req.query;
    const query = nodeId ? { nodeId: String(nodeId) } : {};
    const batches = await Batch.find(query)
      .sort({ receivedAt: -1 })
      .limit(Number(limit));
    res.json(batches);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

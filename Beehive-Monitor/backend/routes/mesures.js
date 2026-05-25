const express = require('express');
const router = express.Router();
const Mesure = require('../models/Mesure');
const Ruche = require('../models/Ruche');

// @route   GET /api/mesures/:nodeId
// @desc    Get historical measures for a hive
router.get('/:nodeId', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 100;
        const measures = await Mesure.find({ nodeId: req.params.nodeId })
            .sort({ timestamp: -1 })
            .limit(limit);
        res.json(measures);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/mesures
// @desc    Save a new batch of measures (from MQTT bridging or similar)
router.post('/', async (req, res) => {
    try {
        const { nodeId, measurements } = req.body;
        const ruche = await Ruche.findOne({ nodeId });
        if (!ruche) return res.status(404).json({ message: 'Ruche non trouvée' });

        const createdMeasures = await Mesure.insertMany(
            measurements.map(m => ({
                ...m,
                nodeId,
                rucheId: ruche._id
            }))
        );
        res.status(201).json(createdMeasures);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

module.exports = router;

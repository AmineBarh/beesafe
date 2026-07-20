const express = require('express');
const router = express.Router();
const Intervention = require('../models/Intervention');
const Ruche = require('../models/Ruche');

// @route   GET /api/interventions
// @desc    Get interventions by rucheId (query param) - primary path
router.get('/', async (req, res) => {
    try {
        const { rucheId } = req.query;
        if (!rucheId) return res.status(400).json({ message: 'rucheId query param is required' });

        const interventions = await Intervention.find({ rucheId })
            .sort({ createdAt: -1 })
            .lean();
        res.json(interventions);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/interventions/:nodeId
// @desc    Get all interventions for a specific hive (by nodeId) - legacy path
router.get('/:nodeId', async (req, res) => {
    try {
        const ruche = await Ruche.findOne({ nodeId: req.params.nodeId });
        if (!ruche) return res.json([]);

        const interventions = await Intervention.find({ rucheId: ruche._id }).sort({ createdAt: -1 });
        res.json(interventions);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/interventions
// @desc    Add new intervention
router.post('/', async (req, res) => {
    try {
        const { nodeId, ...formData } = req.body;

        const ruche = await Ruche.findOne({ nodeId });
        if (!ruche) {
            return res.status(404).json({ message: 'Ruche non trouvée' });
        }

        const newIntervention = new Intervention({
            ...formData,
            rucheId: ruche._id,
            rucherId: ruche.rucherId
        });

        const savedIntervention = await newIntervention.save();
        res.status(201).json(savedIntervention);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});
// @route   PUT /api/interventions/:id
// @desc    Update an existing intervention (partial update using $set)
router.put('/:id', async (req, res) => {
    try {
        const { _id, rucheId, rucherId, nodeId, apiculteurId, ...updateData } = req.body;

        // Helper to flatten nested objects into dot notation, ignoring null/undefined/empty
        const flatSet = {};
        const flatten = (obj, prefix = '') => {
            for (const key in obj) {
                if (obj[key] === null || obj[key] === undefined || obj[key] === '') continue;
                if (typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
                    flatten(obj[key], `${prefix}${key}.`);
                } else {
                    flatSet[`${prefix}${key}`] = obj[key];
                }
            }
        };
        flatten(updateData);
        flatSet.modifiedAt = new Date().toLocaleDateString('fr-FR', {
            hour: '2-digit', minute: '2-digit'
        });

        const updated = await Intervention.findByIdAndUpdate(
            req.params.id,
            { $set: flatSet },
            { new: true }
        );

        if (!updated) {
            return res.status(404).json({ message: 'Intervention non trouvée' });
        }
        res.json(updated);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

module.exports = router;

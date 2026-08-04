const express = require('express');
const router = express.Router();
const Intervention = require('../models/Intervention');
const Ruche = require('../models/Ruche');
const { canViewApiary, canManageApiary } = require('../services/authz');
const { audit } = require('../services/audit');

// Inspector identity is derived from the authenticated user — never the client.
function inspectorFields(user) {
    const displayName = [user.prenom, user.nom].filter(Boolean).join(' ').trim() || user.email;
    return { apiculteurId: user._id, apiculteurNom: displayName };
}

// @route   GET /api/interventions?rucheId=...
router.get('/', async (req, res) => {
    try {
        const { rucheId } = req.query;
        if (!rucheId) return res.status(400).json({ message: 'rucheId query param is required' });

        const ruche = await Ruche.findById(rucheId).select('rucherId').lean();
        if (!ruche) return res.status(404).json({ message: 'Ruche non trouvée' });
        if (!(await canViewApiary(req.user, ruche.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        const interventions = await Intervention.find({ rucheId, deletedAt: null })
            .sort({ createdAt: -1 }).lean();
        res.json(interventions);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/interventions/:nodeId  (legacy: by hive nodeId)
router.get('/:nodeId', async (req, res) => {
    try {
        const ruche = await Ruche.findOne({ nodeId: req.params.nodeId }).select('_id rucherId').lean();
        if (!ruche) return res.json([]);
        if (!(await canViewApiary(req.user, ruche.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        const interventions = await Intervention.find({ rucheId: ruche._id, deletedAt: null })
            .sort({ createdAt: -1 });
        res.json(interventions);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/interventions
// @desc    Record an inspection. Inspector = authenticated user (server-stamped).
router.post('/', async (req, res) => {
    try {
        // Strip any client-supplied inspector identity — it is set server-side.
        const { nodeId, apiculteurId, apiculteurNom, _id, ...formData } = req.body;

        const ruche = await Ruche.findOne({ nodeId }).select('_id rucherId').lean();
        if (!ruche) return res.status(404).json({ message: 'Ruche non trouvée' });
        if (!(await canManageApiary(req.user, ruche.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        const saved = await Intervention.create({
            ...formData,
            ...inspectorFields(req.user),
            rucheId: ruche._id,
            rucherId: ruche.rucherId,
        });

        await audit(req, 'INTERVENTION_CREATED', { entityType: 'Intervention', entityId: saved._id });
        res.status(201).json(saved);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   PUT /api/interventions/:id  (partial update)
router.put('/:id', async (req, res) => {
    try {
        const existing = await Intervention.findOne({ _id: req.params.id, deletedAt: null })
            .select('rucherId').lean();
        if (!existing) return res.status(404).json({ message: 'Intervention non trouvée' });
        if (!(await canManageApiary(req.user, existing.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        // Never let the client change ids or the inspector identity via update.
        const { _id, rucheId, rucherId, nodeId, apiculteurId, apiculteurNom, ...updateData } = req.body;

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
        flatSet.modifiedAt = new Date().toLocaleDateString('fr-FR', { hour: '2-digit', minute: '2-digit' });

        const updated = await Intervention.findByIdAndUpdate(req.params.id, { $set: flatSet }, { new: true });
        res.json(updated);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   DELETE /api/interventions/:id
router.delete('/:id', async (req, res) => {
    try {
        const existing = await Intervention.findOne({ _id: req.params.id, deletedAt: null })
            .select('rucherId').lean();
        if (!existing) return res.status(404).json({ message: 'Intervention non trouvée' });
        
        if (!(await canManageApiary(req.user, existing.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        await Intervention.findByIdAndUpdate(req.params.id, {
            $set: { 
                deletedAt: new Date(),
                deletedById: req.user._id
            }
        });
        
        await audit(req, 'INTERVENTION_DELETED', { entityType: 'Intervention', entityId: req.params.id });
        res.json({ message: 'Intervention supprimée' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

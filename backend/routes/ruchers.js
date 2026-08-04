const express = require('express');
const router = express.Router();
const Rucher = require('../models/Rucher');
const Ruche = require('../models/Ruche');
const Intervention = require('../models/Intervention');
const {
    canViewApiary, canManageApiary, canDeleteApiary, visibleApiaryIds,
} = require('../services/authz');
const { audit } = require('../services/audit');

// @route   GET /api/ruchers
// @desc    List only the apiaries the caller may see (owned + assigned; all for super-admin)
router.get('/', async (req, res) => {
    try {
        const ids = await visibleApiaryIds(req.user);
        const ruchers = await Rucher.find({ _id: { $in: ids }, deletedAt: null }).lean();
        const enriched = await Promise.all(ruchers.map(async (r) => {
            const count = await Ruche.countDocuments({ rucherId: r._id });
            return { ...r, hivesCount: count };
        }));
        res.json(enriched);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/ruchers/:id
router.get('/:id', async (req, res) => {
    try {
        if (!(await canViewApiary(req.user, req.params.id))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        const rucher = await Rucher.findOne({ _id: req.params.id, deletedAt: null }).lean();
        if (!rucher) return res.status(404).json({ message: 'Rucher non trouvé' });
        const ruches = await Ruche.find({ rucherId: req.params.id }).lean();
        res.json({ ...rucher, ruches });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/ruchers
// @desc    Create an apiary. The creator is the OWNER — never trust a client ownerId.
router.post('/', async (req, res) => {
    try {
        const { nom, localisation, dateCreation } = req.body;
        if (!nom || !localisation?.adresse) {
            return res.status(400).json({ message: 'Nom et adresse sont obligatoires.' });
        }

        const rucher = await Rucher.create({
            nom,
            localisation: {
                adresse: localisation.adresse,
                lat: localisation.lat,
                lng: localisation.lng,
            },
            proprietaireId: req.user._id, // owner = authenticated creator
            createdAt: dateCreation ? new Date(dateCreation) : new Date(),
        });

        await audit(req, 'APIARY_CREATED', { entityType: 'Rucher', entityId: rucher._id, metadata: { nom } });
        res.status(201).json(rucher);
    } catch (err) {
        console.error('Create Rucher Error:', err);
        res.status(400).json({ message: err.message });
    }
});

// @route   PUT /api/ruchers/:id
// @desc    Update apiary details — requires manage rights (owner/assigned-manager/super-admin)
router.put('/:id', async (req, res) => {
    try {
        if (!(await canManageApiary(req.user, req.params.id))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        // Whitelist updatable fields — never let the client move ownership here.
        const { nom, localisation, nbRuches } = req.body;
        const update = {};
        if (nom !== undefined) update.nom = nom;
        if (localisation !== undefined) update.localisation = localisation;
        if (nbRuches !== undefined) update.nbRuches = nbRuches;

        const updated = await Rucher.findOneAndUpdate(
            { _id: req.params.id, deletedAt: null }, update, { new: true }
        );
        if (!updated) return res.status(404).json({ message: 'Rucher non trouvé' });
        await audit(req, 'APIARY_UPDATED', { entityType: 'Rucher', entityId: updated._id });
        res.json(updated);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   DELETE /api/ruchers/:id
// @desc    Soft-delete an apiary — ONLY the owner or a super-admin (never an assignee)
router.delete('/:id', async (req, res) => {
    try {
        if (!(await canDeleteApiary(req.user, req.params.id))) {
            return res.status(403).json({ message: 'Seul le propriétaire peut supprimer ce rucher' });
        }
        const rucher = await Rucher.findOne({ _id: req.params.id, deletedAt: null });
        if (!rucher) return res.status(404).json({ message: 'Rucher non trouvé' });

        const now = new Date();
        rucher.deletedAt = now;
        rucher.deletedById = req.user._id;
        await rucher.save();

        // Soft-delete the apiary's interventions too (keep the audit trail / restore window).
        const rucheIds = (await Ruche.find({ rucherId: rucher._id }).select('_id').lean()).map((r) => r._id);
        await Intervention.updateMany(
            { rucheId: { $in: rucheIds }, deletedAt: null },
            { $set: { deletedAt: now, deletedById: req.user._id } }
        );

        await audit(req, 'APIARY_DELETED', { entityType: 'Rucher', entityId: rucher._id, metadata: { soft: true } });
        res.json({ message: 'Rucher supprimé (récupérable par un administrateur).' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/ruchers/:id/stats
router.get('/:id/stats', async (req, res) => {
    try {
        if (!(await canViewApiary(req.user, req.params.id))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        const ruches = await Ruche.find({ rucherId: req.params.id }).lean();
        if (ruches.length === 0) {
            return res.json({
                totalCadresHausse: 0,
                derniereRecolte: null,
                comportement: { calme: 0, total: 0, pct: 0 },
            });
        }

        const rucheIds = ruches.map((r) => r._id);
        const latestInterventions = await Promise.all(
            rucheIds.map((id) =>
                Intervention.findOne({ rucheId: id, deletedAt: null }).sort({ createdAt: -1 }).lean()
            )
        );
        const validInterventions = latestInterventions.filter(Boolean);

        const totalCadresHausse = validInterventions.reduce(
            (sum, iv) => sum + (iv.recolte?.nbCadresHausse || 0), 0
        );

        const allWithRecolte = await Intervention.find({
            rucheId: { $in: rucheIds },
            deletedAt: null,
            'recolte.dateRecolte': { $ne: null, $ne: '' },
        }).sort({ createdAt: -1 }).limit(1).lean();
        const derniereRecolte = allWithRecolte.length > 0 ? allWithRecolte[0].recolte.dateRecolte : null;

        const withComportement = validInterventions.filter((iv) => iv.sante?.comportement);
        const calmeCount = withComportement.filter((iv) => iv.sante.comportement === 'Calme').length;

        res.json({
            totalCadresHausse,
            derniereRecolte,
            comportement: {
                calme: calmeCount,
                total: withComportement.length,
                pct: withComportement.length > 0 ? Math.round((calmeCount / withComportement.length) * 100) : 0,
            },
        });
    } catch (err) {
        console.error('Stats Error:', err);
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

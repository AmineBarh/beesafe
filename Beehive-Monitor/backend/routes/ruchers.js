const express = require('express');
const router = express.Router();
const Rucher = require('../models/Rucher');
const Ruche = require('../models/Ruche');

// @route   GET /api/ruchers
// @desc    Get all ruchers with hive count
router.get('/', async (req, res) => {
    try {
        const ruchers = await Rucher.find().lean();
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
// @desc    Get a single rucher with its hives
router.get('/:id', async (req, res) => {
    try {
        const rucher = await Rucher.findById(req.params.id).lean();
        if (!rucher) return res.status(404).json({ message: 'Rucher non trouvé' });
        const ruches = await Ruche.find({ rucherId: req.params.id }).lean();
        res.json({ ...rucher, ruches });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/ruchers
// @desc    Create a new rucher
router.post('/', async (req, res) => {
    try {
        const { nom, localisation, proprietaireId, dateCreation } = req.body;

        if (!nom || !localisation?.adresse) {
            return res.status(400).json({ message: 'Nom et adresse sont obligatoires.' });
        }

        // Use the first existing user as proprietaire if none provided
        let ownerId = proprietaireId;
        if (!ownerId) {
            const User = require('../models/User');
            let user = await User.findOne().lean();
            if (!user) {
                // Auto-create a default user to prevent blocks during dev
                const newUser = new User({
                    nom: 'Apiculteur',
                    prenom: 'Par Défaut',
                    email: 'test@beesafe.com',
                    motDePasse: '123456'
                });
                user = await newUser.save();
            }
            ownerId = user._id;
        }

        const rucher = new Rucher({
            nom,
            localisation,
            proprietaireId: ownerId,
            createdAt: dateCreation ? new Date(dateCreation) : new Date()
        });

        const saved = await rucher.save();

        // 1. Update owner's rucherIds list
        try {
            const User = require('../models/User');
            await User.findByIdAndUpdate(
                saved.proprietaireId,
                { $addToSet: { rucherIds: saved._id } }
            );
        } catch (updateErr) {
            console.warn('[DB] Could not update User relational data:', updateErr.message);
        }

        res.status(201).json(saved);
    } catch (err) {
        console.error('Create Rucher Error:', err);
        res.status(400).json({ message: err.message });
    }
});

// @route   PUT /api/ruchers/:id
// @desc    Update a rucher
router.put('/:id', async (req, res) => {
    try {
        const updated = await Rucher.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!updated) return res.status(404).json({ message: 'Rucher non trouvé' });
        res.json(updated);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   DELETE /api/ruchers/:id
// @desc    Delete a rucher and all its associated ruches and interventions
router.delete('/:id', async (req, res) => {
    try {
        const Intervention = require('../models/Intervention');
        const Ruche = require('../models/Ruche');

        // 1. Delete all interventions associated with this rucher
        await Intervention.deleteMany({ rucherId: req.params.id });

        // 2. Delete all ruches associated with this rucher
        await Ruche.deleteMany({ rucherId: req.params.id });

        // 3. Delete the rucher itself
        const rucher = await Rucher.findByIdAndDelete(req.params.id);

        if (!rucher) return res.status(404).json({ message: 'Rucher non trouvé' });

        // 3. Remove rucherId from owner's rucherIds list
        try {
            const User = require('../models/User');
            await User.findByIdAndUpdate(
                rucher.proprietaireId,
                { $pull: { rucherIds: rucher._id } }
            );
        } catch (updateErr) {
            console.warn('[DB] Could not update User relational data during deletion:', updateErr.message);
        }

        res.json({ message: 'Rucher et toutes ses ruches/inspections ont été supprimés.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});
// @route   GET /api/ruchers/:id/stats
// @desc    Get production stats for a rucher (aggregated from latest interventions per ruche)
router.get('/:id/stats', async (req, res) => {
    try {
        const Intervention = require('../models/Intervention');

        // Get all ruches in this rucher
        const ruches = await Ruche.find({ rucherId: req.params.id }).lean();
        if (ruches.length === 0) {
            return res.json({
                totalCadresHausse: 0,
                derniereRecolte: null,
                comportement: { calme: 0, total: 0, pct: 0 }
            });
        }

        const rucheIds = ruches.map(r => r._id);

        // For each ruche, get the latest intervention
        const latestInterventions = await Promise.all(
            rucheIds.map(id =>
                Intervention.findOne({ rucheId: id })
                    .sort({ createdAt: -1 })
                    .lean()
            )
        );

        const validInterventions = latestInterventions.filter(Boolean);

        // 1. Sum recolte.nbCadresHausse from latest interventions
        const totalCadresHausse = validInterventions.reduce((sum, iv) => {
            return sum + (iv.recolte?.nbCadresHausse || 0);
        }, 0);

        // 2. Find the most recent dateRecolte across all interventions (not just latest per ruche)
        const allWithRecolte = await Intervention.find({
            rucheId: { $in: rucheIds },
            'recolte.dateRecolte': { $ne: null, $ne: '' }
        }).sort({ createdAt: -1 }).limit(1).lean();

        const derniereRecolte = allWithRecolte.length > 0
            ? allWithRecolte[0].recolte.dateRecolte
            : null;

        // 3. Comportement: % of latest interventions where sante.comportement === 'Calme'
        const withComportement = validInterventions.filter(iv => iv.sante?.comportement);
        const calmeCount = withComportement.filter(iv => iv.sante.comportement === 'Calme').length;

        res.json({
            totalCadresHausse,
            derniereRecolte,
            comportement: {
                calme: calmeCount,
                total: withComportement.length,
                pct: withComportement.length > 0
                    ? Math.round((calmeCount / withComportement.length) * 100)
                    : 0
            }
        });
    } catch (err) {
        console.error('Stats Error:', err);
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

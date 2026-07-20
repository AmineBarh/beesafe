const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Rucher = require('../models/Rucher');

// ─────────────────────────────────────────────────────────────────────────────
// Helper: build a display name from a user doc
// ─────────────────────────────────────────────────────────────────────────────
function displayName(user) {
    return [user.prenom, user.nom].filter(Boolean).join(' ');
}

// @route   GET /api/apiculteurs
// @desc    Get all apiculteurs (role = 'apiculteur'), populate their rucher names
router.get('/', async (req, res) => {
    try {
        const apiculteurs = await User.find({ role: 'apiculteur' })
            .lean();

        // Populate rucher info for each apiculteur
        const enriched = await Promise.all(apiculteurs.map(async (u) => {
            const ruchers = await Rucher.find(
                { _id: { $in: u.rucherIds || [] } },
                { nom: 1, 'localisation.adresse': 1 }
            ).lean();
            return { ...u, displayName: displayName(u), ruchers };
        }));

        res.json(enriched);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/apiculteurs/by-rucher/:rucherId
// @desc    Get only apiculteurs assigned to a specific rucher — used by the intervention form
router.get('/by-rucher/:rucherId', async (req, res) => {
    try {
        const apiculteurs = await User.find({
            role: 'apiculteur',
            rucherIds: req.params.rucherId
        }).lean();

        const result = apiculteurs.map(u => ({
            ...u,
            displayName: displayName(u)
        }));

        res.json(result);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/apiculteurs/:id
// @desc    Get a single apiculteur with their rucher details
router.get('/:id', async (req, res) => {
    try {
        const user = await User.findById(req.params.id).lean();
        if (!user || user.role !== 'apiculteur') {
            return res.status(404).json({ message: 'Apiculteur non trouvé' });
        }
        const ruchers = await Rucher.find(
            { _id: { $in: user.rucherIds || [] } },
            { nom: 1, 'localisation.adresse': 1 }
        ).lean();
        res.json({ ...user, displayName: displayName(user), ruchers });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/apiculteurs
// @desc    Create a new apiculteur
router.post('/', async (req, res) => {
    try {
        const { nom, prenom, email, telephone, rucherIds } = req.body;

        if (!nom || !email) {
            return res.status(400).json({ message: 'Nom et email sont obligatoires.' });
        }

        // Check email uniqueness
        const existing = await User.findOne({ email });
        if (existing) {
            return res.status(409).json({ message: 'Un apiculteur avec cet email existe déjà.' });
        }

        const apiculteur = new User({
            nom,
            prenom: prenom || '',
            email,
            telephone: telephone || '',
            role: 'apiculteur',
            rucherIds: rucherIds || []
        });

        const saved = await apiculteur.save();
        res.status(201).json({ ...saved.toObject(), displayName: displayName(saved) });
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   PUT /api/apiculteurs/:id
// @desc    Update an apiculteur (nom, prenom, email, telephone, rucherIds)
router.put('/:id', async (req, res) => {
    try {
        const { nom, prenom, email, telephone, rucherIds } = req.body;

        // If email is changing, check it's not already taken
        if (email) {
            const existing = await User.findOne({ email, _id: { $ne: req.params.id } });
            if (existing) {
                return res.status(409).json({ message: 'Cet email est déjà utilisé par un autre apiculteur.' });
            }
        }

        const updated = await User.findByIdAndUpdate(
            req.params.id,
            {
                ...(nom !== undefined && { nom }),
                ...(prenom !== undefined && { prenom }),
                ...(email !== undefined && { email }),
                ...(telephone !== undefined && { telephone }),
                ...(rucherIds !== undefined && { rucherIds })
            },
            { new: true }
        ).lean();

        if (!updated) return res.status(404).json({ message: 'Apiculteur non trouvé' });

        res.json({ ...updated, displayName: displayName(updated) });
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   DELETE /api/apiculteurs/:id
// @desc    Delete an apiculteur (interventions keep historical apiculteurNom string)
router.delete('/:id', async (req, res) => {
    try {
        const deleted = await User.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Apiculteur non trouvé' });
        res.json({ message: `Apiculteur "${displayName(deleted)}" supprimé.` });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

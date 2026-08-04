const express = require('express');
const router = express.Router();
const Ruche = require('../models/Ruche');
const multer = require('multer');
const path = require('path');
const { canViewApiary, canManageApiary, visibleApiaryIds } = require('../services/authz');
const { audit } = require('../services/audit');

// Configure multer for photo storage
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/ruches/');
    },
    filename: (req, file, cb) => {
        cb(null, `${req.params.id}-${Date.now()}${path.extname(file.originalname)}`);
    }
});
const upload = multer({ storage });

// @route   GET /api/ruches/overview
// @desc    Get all hives with their latest intervention, sensor data, and alert level
router.get('/overview', async (req, res) => {
    try {
        const Ruche = require('../models/Ruche');
        const Intervention = require('../models/Intervention');
        const Mesure = require('../models/Mesure');
        const Rucher = require('../models/Rucher');

        // Only hives inside apiaries the caller may see.
        const apiaryIds = await visibleApiaryIds(req.user);
        const ruches = await Ruche.find({ rucherId: { $in: apiaryIds }, deletedAt: null })
            .populate('rucherId').lean();

        const enhancedRuches = await Promise.all(ruches.map(async (ruche) => {
            // 1. Get latest Intervention for behavior
            const latestIntervention = await Intervention.findOne({ rucheId: ruche._id })
                .sort({ createdAt: -1 })
                .lean();

            // 2. Get two most recent Mesures (for trend detection)
            let latestMesure = null;
            let previousMesure = null;
            if (ruche.nodeId != null) {
                const mesures = await Mesure.find({ nodeId: String(ruche.nodeId) })
                    .sort({ timestamp: -1 })
                    .limit(2)
                    .lean();
                if (mesures.length >= 1) latestMesure = mesures[0];
                if (mesures.length >= 2) previousMesure = mesures[1];
            }

            // 3. Count total interventions
            const inspectionCount = await Intervention.countDocuments({ rucheId: ruche._id });

            // 4. Compute alert level
            const alertResult = computeAlertLevel(latestMesure, previousMesure, latestIntervention);

            return {
                ...ruche,
                location: ruche.rucherId?.localisation?.adresse,
                comportement: latestIntervention?.sante?.comportement,
                temperature: latestMesure?.temperature,
                humidity: latestMesure?.humidity,
                weight: latestMesure?.weight != null ? latestMesure.weight / 1000.0 : null,
                prediction: latestMesure?.prediction || 'Normal',
                inspectionCount: inspectionCount,
                lastInspectionDate: latestIntervention?.dateInspection || latestIntervention?.createdAt,
                alertLevel: alertResult.level,
                alertReasons: alertResult.reasons
            };
        }));

        res.json(enhancedRuches);
    } catch (err) {
        console.error('Overview Error:', err);
        res.status(500).json({ message: err.message });
    }
});

/**
 * Compute alert level from sensor data.
 * Returns { level: 'normal'|'watch'|'warning'|'critical', reasons: string[] }
 */
function computeAlertLevel(latest, previous, intervention) {
    const reasons = [];
    let maxSeverity = 0; // 0=normal, 1=watch, 2=warning, 3=critical

    if (!latest) {
        return { level: 'normal', reasons: [] };
    }

    const temp = latest.temperature;
    const hum = latest.humidity;
    const wt = latest.weight != null ? latest.weight / 1000.0 : null;

    // --- Temperature thresholds ---
    if (temp != null) {
        if (temp < 20) {
            maxSeverity = Math.max(maxSeverity, 3);
            reasons.push(`Température critique basse: ${temp}°C`);
        } else if (temp >= 20 && temp < 30) {
            maxSeverity = Math.max(maxSeverity, 2);
            reasons.push(`Température basse: ${temp}°C`);
        } else if (temp > 38) {
            maxSeverity = Math.max(maxSeverity, 3);
            reasons.push(`Température critique haute: ${temp}°C`);
        } else if (temp >= 36 && temp <= 38) {
            maxSeverity = Math.max(maxSeverity, 2);
            reasons.push(`Température élevée: ${temp}°C`);
        }
        // 30-36°C is the normal bee cluster range → no alert
    }

    // --- Humidity thresholds ---
    if (hum != null) {
        if (hum < 40) {
            maxSeverity = Math.max(maxSeverity, 3);
            reasons.push(`Humidité critique basse: ${hum}%`);
        } else if (hum > 90) {
            maxSeverity = Math.max(maxSeverity, 3);
            reasons.push(`Humidité critique haute: ${hum}%`);
        } else if (hum >= 85 && hum <= 90) {
            maxSeverity = Math.max(maxSeverity, 2);
            reasons.push(`Humidité élevée: ${hum}%`);
        }
    }

    // --- Trend detection (requires previous measurement) ---
    if (previous) {
        const timeDiffMs = new Date(latest.timestamp) - new Date(previous.timestamp);
        const timeDiffMin = timeDiffMs / 60000;

        // Sudden temperature drop: >2°C in <60 minutes
        if (temp != null && previous.temperature != null && timeDiffMin > 0 && timeDiffMin < 60) {
            const tempDrop = previous.temperature - temp;
            if (tempDrop > 2) {
                maxSeverity = Math.max(maxSeverity, 3);
                reasons.push(`Chute brutale de température: -${tempDrop.toFixed(1)}°C en ${Math.round(timeDiffMin)} min`);
            }
        }

        // Sudden weight drop: >2kg in <10 minutes (possible theft or swarm)
        if (wt != null && previous.weight != null && timeDiffMin > 0 && timeDiffMin < 10) {
            const prevWt = previous.weight / 1000.0;
            const weightDrop = prevWt - wt;
            if (weightDrop > 2) {
                maxSeverity = Math.max(maxSeverity, 3);
                reasons.push(`Chute brutale de poids: -${weightDrop.toFixed(1)}kg en ${Math.round(timeDiffMin)} min`);
            }
        }
    }



    const levels = ['normal', 'watch', 'warning', 'critical'];
    return { level: levels[maxSeverity], reasons };
}

// @route   GET /api/ruches/:id
// @desc    Get single hive details
router.get('/:id', async (req, res) => {
    try {
        const ruche = await Ruche.findOne({ _id: req.params.id, deletedAt: null }).populate('rucherId');
        if (!ruche) return res.status(404).json({ message: 'Ruche non trouvée' });
        if (!(await canViewApiary(req.user, ruche.rucherId?._id || ruche.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        res.json(ruche);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/ruches
// @desc    Create a new hive
router.post('/', async (req, res) => {
    try {
        const { nom, rucherId, typeRuche, typeEssaim, reine, nodeId, createdAt } = req.body;

        // Must be able to manage the target apiary to add a hive to it.
        if (!(await canManageApiary(req.user, rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        const newRuche = new Ruche({
            nom,
            rucherId,
            typeRuche,
            typeEssaim,
            createdAt: createdAt ? new Date(createdAt) : new Date(),
            reine,
            nodeId: nodeId ? Number(nodeId) : undefined
        });

        const savedRuche = await newRuche.save();

        // 2. Update Rucher's rucheIds list and increment nbRuches
        try {
            const Rucher = require('../models/Rucher');
            await Rucher.findByIdAndUpdate(
                savedRuche.rucherId,
                {
                    $addToSet: { rucheIds: savedRuche._id },
                    $inc: { nbRuches: 1 }
                }
            );
        } catch (updateErr) {
            console.warn('[DB] Could not update Rucher relational data:', updateErr.message);
        }

        res.status(201).json(savedRuche);
    } catch (err) {
        console.error('Create Ruche Error:', err);
        res.status(400).json({ message: err.message });
    }
});

// @route   DELETE /api/ruches/:id
// @desc    Delete a hive and all its associated interventions
router.delete('/:id', async (req, res) => {
    try {
        const Intervention = require('../models/Intervention');
        const ruche = await Ruche.findOne({ _id: req.params.id, deletedAt: null });
        if (!ruche) return res.status(404).json({ message: 'Ruche non trouvée' });

        if (!(await canManageApiary(req.user, ruche.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        const now = new Date();
        // Soft-delete the hive and its interventions (keep the restore window).
        ruche.deletedAt = now;
        ruche.deletedById = req.user._id;
        await ruche.save();
        await Intervention.updateMany(
            { rucheId: ruche._id, deletedAt: null },
            { $set: { deletedAt: now, deletedById: req.user._id } }
        );

        try {
            const Rucher = require('../models/Rucher');
            await Rucher.findByIdAndUpdate(ruche.rucherId, {
                $pull: { rucheIds: ruche._id },
                $inc: { nbRuches: -1 },
            });
        } catch (updateErr) {
            console.warn('[DB] Could not update Rucher relational data during deletion:', updateErr.message);
        }

        await audit(req, 'HIVE_DELETED', { entityType: 'Ruche', entityId: ruche._id, metadata: { soft: true } });
        res.json({ message: 'Ruche supprimée (récupérable par un administrateur).' });
    } catch (err) {
        console.error('Delete Ruche Error:', err);
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/ruches/:id/photo
// @desc    Upload photo for a hive
router.post('/:id/photo', upload.single('photo'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ message: 'Aucun fichier uploadé' });

        const target = await Ruche.findOne({ _id: req.params.id, deletedAt: null }).select('rucherId').lean();
        if (!target) return res.status(404).json({ message: 'Ruche non trouvée' });
        if (!(await canManageApiary(req.user, target.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }

        const photoUrl = `/uploads/ruches/${req.file.filename}`;
        const ruche = await Ruche.findByIdAndUpdate(req.params.id, { photo: photoUrl }, { new: true });
        res.json({ photoUrl });
    } catch (err) {
        console.error('Photo Upload Error:', err);
        res.status(500).json({ message: err.message });
    }
});

// @route   PATCH /api/ruches/:id
// @desc    Update a hive
router.patch('/:id', async (req, res) => {
    try {
        const target = await Ruche.findOne({ _id: req.params.id, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Ruche non trouvée' });
        if (!(await canManageApiary(req.user, target.rucherId))) {
            return res.status(403).json({ message: 'Accès refusé' });
        }
        // Never allow moving a hive to another apiary or resurrecting via client input.
        const { rucherId, deletedAt, deletedById, _id, ...safe } = req.body;
        const ruche = await Ruche.findByIdAndUpdate(req.params.id, safe, { new: true });
        res.json(ruche);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const Mesure = require('../models/Mesure');
const Ruche = require('../models/Ruche');
const { canViewNode, canManageNode } = require('../services/authz');

// ── Bucket config for downsampling ───────────────────────────────────────────
// Each range maps to: how far back to query, and how many minutes per bucket.
// "raw" means no aggregation (bucket = null).
const RANGE_CONFIG = {
    day:   { ms: 24 * 60 * 60 * 1000,       bucketMinutes: null },   // raw, ~8640 pts max but 1 day is fine
    week:  { ms: 7 * 24 * 60 * 60 * 1000,   bucketMinutes: 15 },    // 15-min avg → ~672 pts
    month: { ms: 30 * 24 * 60 * 60 * 1000,  bucketMinutes: 60 },    // 1-hour avg → ~720 pts
    all:   { ms: null,                        bucketMinutes: 360 },   // 6-hour avg → bounded
};

// Valid fields the client can request
const VALID_FIELDS = ['temperature', 'humidity', 'weight', 'rssi', 'snr', 'prediction'];

// @route   GET /api/mesures/debug-coverage
// @desc    TEMP diagnostic — shows Mesure doc count per day for a nodeId,
//          so we can see where data coverage actually starts/stops.
router.get('/debug-coverage', async (req, res) => {
    try {
        const { nodeId } = req.query;
        if (!nodeId) return res.status(400).json({ message: 'nodeId is required' });
        if (!(await canViewNode(req.user, nodeId))) return res.status(403).json({ message: 'Accès refusé' });

        const first = await Mesure.findOne({ nodeId: String(nodeId) }).sort({ timestamp: 1 }).lean();
        const last = await Mesure.findOne({ nodeId: String(nodeId) }).sort({ timestamp: -1 }).lean();
        const total = await Mesure.countDocuments({ nodeId: String(nodeId) });

        const perDay = await Mesure.aggregate([
            { $match: { nodeId: String(nodeId) } },
            {
                $group: {
                    _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp', timezone: 'Europe/Paris' } },
                    count: { $sum: 1 },
                }
            },
            { $sort: { _id: 1 } },
        ]);

        res.json({ nodeId: String(nodeId), total, firstTimestamp: first?.timestamp, lastTimestamp: last?.timestamp, perDay });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/mesures/history
// @desc    Get downsampled historical data for a single sensor field
//          Query params:
//            nodeId (required) - sensor node ID
//            field  (required) - one of: temperature, humidity, weight, rssi, snr, prediction
//            range  (optional) - one of: day, week, month, all (default: week)
router.get('/history', async (req, res) => {
    try {
        const { nodeId, field, range = 'week' } = req.query;

        if (!nodeId) return res.status(400).json({ message: 'nodeId is required' });
        if (!(await canViewNode(req.user, nodeId))) return res.status(403).json({ message: 'Accès refusé' });
        if (!field || !VALID_FIELDS.includes(field)) {
            return res.status(400).json({ message: `field must be one of: ${VALID_FIELDS.join(', ')}` });
        }

        const config = RANGE_CONFIG[range];
        if (!config) {
            return res.status(400).json({ message: `range must be one of: ${Object.keys(RANGE_CONFIG).join(', ')}` });
        }

        // Build date filter
        const matchStage = {
            nodeId: String(nodeId),
            [field]: { $ne: null },
        };
        if (config.ms) {
            matchStage.timestamp = { $gte: new Date(Date.now() - config.ms) };
        }

        // ── RAW mode (no downsampling) ──────────────────────────────────────
        if (!config.bucketMinutes) {
            console.log('[DEBUG /history] matchStage:', JSON.stringify(matchStage));
            const totalCount = await Mesure.countDocuments({ nodeId: String(nodeId) });
            const filteredCount = await Mesure.countDocuments(matchStage);
            console.log(`[DEBUG /history] Total docs for nodeId ${nodeId}: ${totalCount}, after filter: ${filteredCount}`);
            
            const docs = await Mesure.find(matchStage)
                .sort({ timestamp: 1 })
                .select({ [field]: 1, timestamp: 1, _id: 0 })
                .lean();

            console.log(`[DEBUG /history] docs.length: ${docs.length}, first:`, docs[0]);

            const points = docs.map(d => {
                let val = d[field];
                if (field === 'prediction') {
                    if (typeof val === 'string') {
                        const revMap = {
                            'Normal': 0, 'Active': 0,
                            'Reine manquante': 1, 'Missing Queen': 1,
                            'Naissance de reine': 2, 'Queen Hatching': 2,
                            'Pré-essaimage': 3, 'Pre Swarm': 3, 'Pre-Swarm': 3,
                            'Essaimage': 4, 'Swarm': 4
                        };
                        val = revMap[val] ?? 0;
                    }
                }
                return {
                    ts: d.timestamp.getTime(),
                    value: field === 'weight' ? parseFloat((val / 1000).toFixed(3)) : val,
                };
            });

            return res.json(points);
        }

        console.log('[DEBUG /history] aggregated matchStage:', JSON.stringify(matchStage));
        const aggTotalCount = await Mesure.countDocuments({ nodeId: String(nodeId) });
        const aggFilteredCount = await Mesure.countDocuments(matchStage);
        const sampleDoc = await Mesure.findOne({ nodeId: String(nodeId) }).sort({ timestamp: -1 }).lean();
        console.log(`[DEBUG /history] Total docs for nodeId ${nodeId}: ${aggTotalCount}, after filter (range=${range}, field=${field}): ${aggFilteredCount}`);
        console.log('[DEBUG /history] most recent doc for this nodeId:', sampleDoc);

        // ── AGGREGATED mode (time-bucketed averages) ────────────────────────
        // Use $dateToString to create a bucket key string (universally supported).
        // Format determines granularity: "%Y-%m-%dT%H" = hourly, "%Y-%m-%dT%H:%M" = per-minute (15-min via rounding).
        let bucketFormat;
        if (config.bucketMinutes >= 360) {
            // 6-hour buckets: group by 6-hour blocks (0,6,12,18)
            bucketFormat = null; // handled below with $subtract trick on hours
        } else if (config.bucketMinutes >= 60) {
            // 1-hour buckets
            bucketFormat = '%Y-%m-%dT%H';
        } else {
            // 15-minute buckets: group by floored 15-min interval
            bucketFormat = null; // handled below
        }

        let groupIdExpr;
        if (config.bucketMinutes === 60) {
            // Hour-level granularity using dateToString — universally compatible
            groupIdExpr = {
                $dateToString: { format: '%Y-%m-%dT%H:00', date: '$timestamp', timezone: 'Europe/Paris' }
            };
        } else if (config.bucketMinutes === 15) {
            // 15-minute granularity: floor minute to nearest 15
            groupIdExpr = {
                $concat: [
                    { $dateToString: { format: '%Y-%m-%dT%H:', date: '$timestamp', timezone: 'Europe/Paris' } },
                    {
                        $cond: [
                            { $lt: [{ $minute: { date: '$timestamp', timezone: 'Europe/Paris' } }, 15] }, '00',
                            { $cond: [
                                { $lt: [{ $minute: { date: '$timestamp', timezone: 'Europe/Paris' } }, 30] }, '15',
                                { $cond: [
                                    { $lt: [{ $minute: { date: '$timestamp', timezone: 'Europe/Paris' } }, 45] }, '30',
                                    '45'
                                ]}
                            ]}
                        ]
                    }
                ]
            };
        } else {
            // 6-hour granularity: floor hour to nearest 6
            groupIdExpr = {
                $concat: [
                    { $dateToString: { format: '%Y-%m-%dT', date: '$timestamp', timezone: 'Europe/Paris' } },
                    {
                        $cond: [
                            { $lt: [{ $hour: { date: '$timestamp', timezone: 'Europe/Paris' } }, 6] }, '00',
                            { $cond: [
                                { $lt: [{ $hour: { date: '$timestamp', timezone: 'Europe/Paris' } }, 12] }, '06',
                                { $cond: [
                                    { $lt: [{ $hour: { date: '$timestamp', timezone: 'Europe/Paris' } }, 18] }, '12',
                                    '18'
                                ]}
                            ]}
                        ]
                    },
                    ':00'
                ]
            };
        }

        const pipeline = [
            { $match: matchStage }
        ];

        // For prediction, map strings to numeric values before grouping so we can average/min/max them
        if (field === 'prediction') {
            pipeline.push({
                $addFields: {
                    predictionNumeric: {
                        $switch: {
                            branches: [
                                { case: { $eq: ['$prediction', 'Normal'] }, then: 0 },
                                { case: { $eq: ['$prediction', 'Active'] }, then: 0 },
                                { case: { $eq: ['$prediction', 'Reine manquante'] }, then: 1 },
                                { case: { $eq: ['$prediction', 'Missing Queen'] }, then: 1 },
                                { case: { $eq: ['$prediction', 'Naissance de reine'] }, then: 2 },
                                { case: { $eq: ['$prediction', 'Queen Hatching'] }, then: 2 },
                                { case: { $eq: ['$prediction', 'Pré-essaimage'] }, then: 3 },
                                { case: { $eq: ['$prediction', 'Pre Swarm'] }, then: 3 },
                                { case: { $eq: ['$prediction', 'Pre-Swarm'] }, then: 3 },
                                { case: { $eq: ['$prediction', 'Essaimage'] }, then: 4 },
                                { case: { $eq: ['$prediction', 'Swarm'] }, then: 4 }
                            ],
                            default: 0
                        }
                    }
                }
            });
        }

        const aggregateField = field === 'prediction' ? '$predictionNumeric' : `$${field}`;

        pipeline.push({
            $group: {
                _id: groupIdExpr,
                firstTs: { $min: '$timestamp' },
                avg: field === 'prediction' ? { $max: aggregateField } : { $avg: aggregateField },
                min: { $min: aggregateField },
                max: { $max: aggregateField },
                count: { $sum: 1 },
            }
        });

        pipeline.push({ $sort: { _id: 1 } });

        const buckets = await Mesure.aggregate(pipeline);

        const points = buckets
            .filter(b => b.avg != null)
            .map(b => ({
                ts: new Date(b.firstTs).getTime(),
                value: field === 'weight'
                    ? parseFloat((b.avg / 1000).toFixed(3))
                    : (field === 'prediction'
                        ? b.avg // avg holds the $max value for prediction
                        : parseFloat(b.avg.toFixed(2))),
                min: field === 'weight' ? parseFloat((b.min / 1000).toFixed(3)) : b.min,
                max: field === 'weight' ? parseFloat((b.max / 1000).toFixed(3)) : b.max,
                count: b.count,
            }));

        res.json(points);
    } catch (err) {
        console.error('[mesures/history] Error:', err);
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/mesures/:nodeId
// @desc    Get historical measures for a hive
router.get('/:nodeId', async (req, res) => {
    try {
        if (!(await canViewNode(req.user, req.params.nodeId))) return res.status(403).json({ message: 'Accès refusé' });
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
        if (!(await canManageNode(req.user, nodeId))) return res.status(403).json({ message: 'Accès refusé' });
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

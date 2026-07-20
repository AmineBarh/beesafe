const mongoose = require('mongoose');

const BatchSchema = new mongoose.Schema({
    rucheId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ruche' },
    nodeId: { type: String },
    rssi: { type: Number },
    snr: { type: Number },
    count: { type: Number },
    received_at: { type: Number },
    received_time: { type: String },
    measurements: [{
        timestamp_node: Number,
        timestamp_abs: String,
        temperature: Number,
        humidity: Number,
        weight: Number,
        prediction: Number
    }],
    receivedAt: { type: Date, default: Date.now }
});

// Index for performance: find batches for a node sorted by reception date
BatchSchema.index({ nodeId: 1, receivedAt: -1 });

module.exports = mongoose.model('Batch', BatchSchema);

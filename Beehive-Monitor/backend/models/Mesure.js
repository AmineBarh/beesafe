const mongoose = require('mongoose');

const MesureSchema = new mongoose.Schema({
    rucheId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ruche', required: true },
    nodeId: { type: String, required: true },
    temperature: { type: Number },
    humidity: { type: Number },
    weight: { type: Number },
    rssi: { type: Number },
    snr: { type: Number },
    prediction: { type: String },
    timestamp: { type: Date, default: Date.now }
}, { timestamps: true });

// Index for fast historical queries
MesureSchema.index({ nodeId: 1, timestamp: -1 });

module.exports = mongoose.model('Mesure', MesureSchema);

const mongoose = require('mongoose');

const RucherSchema = new mongoose.Schema({
    nom: { type: String, required: true },
    localisation: {
        adresse: { type: String, required: true },
        lat: { type: Number },
        lng: { type: Number }
    },
    proprietaireId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    nbRuches: { type: Number, default: 0 },
    rucheIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Ruche' }]
}, { timestamps: true });

module.exports = mongoose.model('Rucher', RucherSchema);

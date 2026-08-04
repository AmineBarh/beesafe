const mongoose = require('mongoose');

const RucherSchema = new mongoose.Schema({
    nom: { type: String, required: true },
    localisation: {
        adresse: { type: String, required: true },
        lat: { type: Number },
        lng: { type: Number }
    },
    // proprietaireId is the OWNER: only the owner (or a super-admin) may delete
    // or transfer the apiary. Access for others is granted via ApiaryAssignment.
    proprietaireId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    nbRuches: { type: Number, default: 0 },
    rucheIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Ruche' }],

    // Soft delete — keep the record + an admin restore window instead of hard delete.
    deletedAt: { type: Date, default: null },
    deletedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('Rucher', RucherSchema);

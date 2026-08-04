const mongoose = require('mongoose');

const RucheSchema = new mongoose.Schema({
    nodeId: { type: Number },
    nom: { type: String, required: true },
    rucherId: { type: mongoose.Schema.Types.ObjectId, ref: 'Rucher' },
    typeRuche: { type: String, default: 'Dadant' },
    typeEssaim: { type: String },
    dateCreation: { type: String },
    photo: { type: String },
    reine: {
        dateNaissance: { type: String },
        race: { type: String },
        marquageCouleur: { type: String },
        anneeMarquage: { type: Number }
    },
    mqttTopic: { type: String },

    // Soft delete
    deletedAt: { type: Date, default: null },
    deletedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('Ruche', RucheSchema);

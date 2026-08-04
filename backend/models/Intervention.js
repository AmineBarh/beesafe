const mongoose = require('mongoose');

const InterventionSchema = new mongoose.Schema({
    rucheId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ruche', required: true },
    rucherId: { type: mongoose.Schema.Types.ObjectId, ref: 'Rucher' },
    apiculteurId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    apiculteurNom: { type: String },
    dateInspection: { type: String, required: true },

    cadres: {
        nourriture: { type: Number },
        vides: { type: Number },
        couvain: { type: Number },
        remplacement: { type: Boolean },
        quelCadre: { type: String }
    },

    observations: {
        oeufsDuJour: { type: Boolean },
        cellulesRoyales: { type: Boolean },
        reineVue: { type: Boolean },
        historiqueReine: { type: String },
        reineAction: { type: String }
    },

    sante: {
        forceColonie: { type: String },
        couvainRegulier: { type: Boolean },
        comportement: { type: String } // "Calme" or "Agressive"
    },

    materiel: {
        nbHausses: { type: Number },
        nbCadresCorps: { type: Number },
        grilleReine: { type: Boolean }
    },

    nourrissement: [{ type: String }],

    evenements: {
        essaimage: { type: Boolean },
        division: { type: Boolean },
        nouvelleRuche: { type: String }
    },

    sanitaire: {
        presenceVaroa: { type: Boolean },
        traitement: { type: String }
    },

    recolte: {
        dateRecolte: { type: String },
        nbCadresHausse: { type: Number }
    },

    modifiedAt: { type: String },

    // Inspector is stamped server-side from the authenticated user — apiculteurId
    // / apiculteurNom above are set from req.user, never trusted from the client.

    // Soft delete
    deletedAt: { type: Date, default: null },
    deletedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('Intervention', InterventionSchema);

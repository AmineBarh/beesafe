const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    nom: { type: String, required: true },
    prenom: { type: String, default: '' },
    email: { type: String, required: true, unique: true },
    telephone: { type: String, default: '' },
    role: { type: String, enum: ['apiculteur', 'admin'], default: 'apiculteur' },
    rucherIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Rucher' }]
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);

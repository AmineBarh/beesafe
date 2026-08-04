const mongoose = require('mongoose');

/**
 * Unified identity model — one account per real person.
 *
 * Replaces the old split of AuthUser (login) + User (directory). A user both
 * logs in AND is a node in the delegation hierarchy:
 *   - role SUPER_ADMIN sees/administers the whole tree; USER sees only its own
 *     branch plus apiaries explicitly assigned to it.
 *   - parentId    = direct manager (null for the super-admin).
 *   - createdById = permanent record of who created this account.
 *   - status      = PENDING (invited, no password yet) | ACTIVE | SUSPENDED.
 *   - tokenVersion = bump to invalidate ALL of this user's sessions at once
 *     (password change, forced logout, suspension).
 *
 * Authorization is enforced in the backend, never trusted from the client.
 */
const UserSchema = new mongoose.Schema({
    nom: { type: String, required: true },
    prenom: { type: String, default: '' },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    telephone: { type: String, default: '' },

    // Auth
    passwordHash: { type: String, default: null }, // null while status = PENDING
    role: { type: String, enum: ['SUPER_ADMIN', 'USER'], default: 'USER' },
    status: { type: String, enum: ['PENDING', 'ACTIVE', 'SUSPENDED'], default: 'ACTIVE' },
    tokenVersion: { type: Number, default: 0 },

    // Hierarchy
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // Soft delete
    deletedAt: { type: Date, default: null },
    deletedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

// Fast hierarchy + lookup queries
UserSchema.index({ parentId: 1 });
UserSchema.index({ status: 1 });

// Never leak the hash to clients.
UserSchema.methods.toSafeJSON = function () {
    return {
        id: this._id,
        nom: this.nom,
        prenom: this.prenom,
        email: this.email,
        telephone: this.telephone,
        role: this.role,
        status: this.status,
        parentId: this.parentId,
        displayName: [this.prenom, this.nom].filter(Boolean).join(' ').trim() || this.email,
    };
};

module.exports = mongoose.model('User', UserSchema);

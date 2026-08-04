const mongoose = require('mongoose');

/**
 * A pending onboarding for a new beekeeper.
 *
 * The manager never sets the invitee's password — they create an invitation and
 * share a single-use link. Only a SHA-256 hash of the token is stored; the raw
 * token is returned exactly once at creation time and never persisted.
 *
 * On acceptance the invitee sets their own password; the User and the apiary
 * assignments are created atomically and the invitation is marked ACCEPTED so
 * the link cannot be reused.
 */
const InvitationSchema = new mongoose.Schema({
    email: { type: String, required: true, lowercase: true, trim: true },
    nom: { type: String, default: '' },
    prenom: { type: String, default: '' },

    invitedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // manager of the new user
    roleToGrant: { type: String, enum: ['USER'], default: 'USER' }, // never invite a super-admin

    // Apiaries to assign on acceptance
    apiaryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Rucher' }],
    permission: { type: String, enum: ['MANAGER', 'VIEWER'], default: 'MANAGER' },

    // Short, human-friendly single-use code (e.g. "KPXTR"). Stored so the manager
    // can re-display + copy it anytime. Security rests on single-use + short expiry
    // + rate-limited accept, not on secrecy of a long token.
    code: { type: String, uppercase: true, trim: true, index: true },
    tokenHash: { type: String, default: null }, // legacy long-token support (optional)
    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED'], default: 'PENDING' },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
}, { timestamps: true });

InvitationSchema.index({ tokenHash: 1 });
InvitationSchema.index({ email: 1, status: 1 });

module.exports = mongoose.model('Invitation', InvitationSchema);

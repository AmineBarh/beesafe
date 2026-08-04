const mongoose = require('mongoose');

/**
 * Grants a user ACCESS to an apiary (rucher) they do NOT own.
 *
 * Ownership (Rucher.proprietaireId) stays separate from access on purpose:
 * only the owner or a super-admin may delete/transfer an apiary, while an
 * assignee can view/manage its hives and interventions. A separate collection
 * (rather than a field on Rucher) lets one apiary have several managers/viewers
 * and preserves the full assignment history.
 */
const ApiaryAssignmentSchema = new mongoose.Schema({
    apiaryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Rucher', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    permission: { type: String, enum: ['MANAGER', 'VIEWER'], default: 'MANAGER' },
    status: { type: String, enum: ['ACTIVE', 'REVOKED'], default: 'ACTIVE' },
    assignedAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
}, { timestamps: true });

// One active assignment per (apiary, user); look-ups by either side.
ApiaryAssignmentSchema.index({ apiaryId: 1, userId: 1, status: 1 });
ApiaryAssignmentSchema.index({ userId: 1, status: 1 });

module.exports = mongoose.model('ApiaryAssignment', ApiaryAssignmentSchema);

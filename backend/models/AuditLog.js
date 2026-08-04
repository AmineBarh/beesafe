const mongoose = require('mongoose');

/**
 * Append-only record of security-relevant actions: logins/failures, password
 * changes, invitations, assignment/revocation, ownership transfer, exports,
 * deletion attempts, suspensions. Written via services/audit.js; never updated
 * or deleted from application code.
 */
const AuditLogSchema = new mongoose.Schema({
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null for anonymous/failed login
    action: { type: String, required: true }, // e.g. 'LOGIN_FAILURE', 'APIARY_ASSIGNED', 'APIARY_DELETED'
    entityType: { type: String, default: null }, // e.g. 'Rucher', 'User', 'Invitation'
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

AuditLogSchema.index({ actorId: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', AuditLogSchema);

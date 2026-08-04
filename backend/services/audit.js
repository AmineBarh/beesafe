const AuditLog = require('../models/AuditLog');

/**
 * Write an immutable audit entry. Best-effort: auditing must never break the
 * request it is recording, so failures are logged and swallowed.
 *
 *   await audit(req, 'APIARY_DELETED', { entityType: 'Rucher', entityId: id });
 */
async function audit(req, action, { actorId, entityType = null, entityId = null, metadata = {} } = {}) {
    try {
        await AuditLog.create({
            actorId: actorId ?? req?.user?._id ?? req?.userId ?? null,
            action,
            entityType,
            entityId,
            metadata,
            ip: req?.ip || req?.headers?.['x-forwarded-for'] || null,
            userAgent: req?.headers?.['user-agent'] || null,
        });
    } catch (err) {
        console.error(`[Audit] failed to record ${action}:`, err.message);
    }
}

module.exports = { audit };

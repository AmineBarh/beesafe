const Rucher = require('../models/Rucher');
const Ruche = require('../models/Ruche');
const User = require('../models/User');
const ApiaryAssignment = require('../models/ApiaryAssignment');

/**
 * Centralized authorization. Every rule is default-deny and evaluated on the
 * SERVER against freshly-loaded records — never trusting ownerId/role/apiaryId
 * sent by the client. Routes must call these; hiding buttons in the app is not
 * security.
 *
 * Ownership vs access:
 *   - owner (Rucher.proprietaireId) or super-admin  → view + manage + delete + assign
 *   - active MANAGER assignment                      → view + manage (NOT delete)
 *   - active VIEWER assignment                       → view only
 */

/** Is `descendantId` somewhere below `ancestorId` in the parent chain? */
async function isDescendant(ancestorId, descendantId) {
    if (String(ancestorId) === String(descendantId)) return false;
    let current = await User.findById(descendantId).select('parentId').lean();
    let hops = 0;
    while (current && current.parentId && hops < 100) {
        if (String(current.parentId) === String(ancestorId)) return true;
        current = await User.findById(current.parentId).select('parentId').lean();
        hops++;
    }
    return false;
}

/** Load a non-deleted apiary, or null. */
async function loadApiary(apiaryId) {
    const a = await Rucher.findById(apiaryId);
    if (!a || a.deletedAt) return null;
    return a;
}

async function activeAssignment(apiaryId, userId, permissions) {
    return ApiaryAssignment.findOne({
        apiaryId,
        userId,
        status: 'ACTIVE',
        permission: { $in: permissions },
    }).lean();
}

/** View: owner, super-admin, or any active assignment (MANAGER or VIEWER). */
async function canViewApiary(user, apiaryId) {
    if (user.role === 'SUPER_ADMIN') return true;
    const apiary = await loadApiary(apiaryId);
    if (!apiary) return false;
    if (String(apiary.proprietaireId) === String(user._id)) return true;
    return !!(await activeAssignment(apiaryId, user._id, ['MANAGER', 'VIEWER']));
}

/** Manage (hives, interventions, telemetry writes): owner, super-admin, MANAGER assignee. */
async function canManageApiary(user, apiaryId) {
    if (user.role === 'SUPER_ADMIN') return true;
    const apiary = await loadApiary(apiaryId);
    if (!apiary) return false;
    if (String(apiary.proprietaireId) === String(user._id)) return true;
    return !!(await activeAssignment(apiaryId, user._id, ['MANAGER']));
}

/** Delete/transfer: ONLY the owner or a super-admin. Never reuse canManageApiary here. */
async function canDeleteApiary(user, apiaryId) {
    if (user.role === 'SUPER_ADMIN') return true;
    const apiary = await loadApiary(apiaryId);
    if (!apiary) return false;
    return String(apiary.proprietaireId) === String(user._id);
}

/**
 * Assign an apiary to `targetUserId`:
 *   - the assigner must be able to manage the apiary, AND
 *   - the target must be a genuine descendant of the assigner (or assigner is
 *     super-admin) — so nobody can grant access to an unrelated account.
 */
async function canAssignApiary(user, apiaryId, targetUserId) {
    if (!(await canManageApiary(user, apiaryId))) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return isDescendant(user._id, targetUserId);
}

/** Map a telemetry nodeId → its apiary id (or null). */
async function nodeApiaryId(nodeId) {
    const n = Number(nodeId);
    const ruche = await Ruche.findOne({
        nodeId: Number.isNaN(n) ? nodeId : n,
        deletedAt: null,
    }).select('rucherId').lean();
    return ruche ? ruche.rucherId : null;
}

/** May the user view telemetry for this hive node? */
async function canViewNode(user, nodeId) {
    const apiaryId = await nodeApiaryId(nodeId);
    if (!apiaryId) return false;
    return canViewApiary(user, apiaryId);
}

/** May the user write/manage telemetry for this hive node? */
async function canManageNode(user, nodeId) {
    const apiaryId = await nodeApiaryId(nodeId);
    if (!apiaryId) return false;
    return canManageApiary(user, apiaryId);
}

/** The nodeIds of every hive a user may view — for scoping telemetry streams. */
async function visibleNodeIds(user) {
    const apiaryIds = await visibleApiaryIds(user);
    const ruches = await Ruche.find({
        rucherId: { $in: apiaryIds }, deletedAt: null, nodeId: { $ne: null },
    }).select('nodeId').lean();
    return ruches.map((r) => String(r.nodeId));
}

/** IDs of every apiary a user may at least view — for list endpoints. */
async function visibleApiaryIds(user) {
    if (user.role === 'SUPER_ADMIN') {
        const all = await Rucher.find({ deletedAt: null }).select('_id').lean();
        return all.map((a) => a._id);
    }
    const owned = await Rucher.find({ proprietaireId: user._id, deletedAt: null }).select('_id').lean();
    const assigned = await ApiaryAssignment.find({ userId: user._id, status: 'ACTIVE' }).select('apiaryId').lean();
    const ids = new Map();
    owned.forEach((a) => ids.set(String(a._id), a._id));
    assigned.forEach((a) => ids.set(String(a.apiaryId), a.apiaryId));
    return [...ids.values()];
}

module.exports = {
    isDescendant,
    canViewApiary,
    canManageApiary,
    canDeleteApiary,
    canAssignApiary,
    visibleApiaryIds,
    canViewNode,
    canManageNode,
    visibleNodeIds,
};

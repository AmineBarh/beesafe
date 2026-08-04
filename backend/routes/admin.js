const express = require('express');
const router = express.Router();
const User = require('../models/User');
const ApiaryAssignment = require('../models/ApiaryAssignment');
const { canAssignApiary, canDeleteApiary, isDescendant } = require('../services/authz');
const { audit } = require('../services/audit');

/**
 * Hierarchy + assignment management. Every check is server-side and default-deny;
 * a manager may only act on their own descendants and the apiaries they control.
 */

// GET /api/admin/team — the caller's descendants (their branch of the tree).
router.get('/team', async (req, res) => {
    try {
        // Direct children; super-admin gets everyone.
        const query = req.user.role === 'SUPER_ADMIN'
            ? { deletedAt: null }
            : { parentId: req.user._id, deletedAt: null };
        const team = await User.find(query).lean();
        res.json(team.map((u) => ({
            id: u._id, nom: u.nom, prenom: u.prenom, email: u.email,
            role: u.role, status: u.status, parentId: u.parentId,
        })));
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

/**
 * POST /api/admin/assignments  { apiaryId, userId, permission }
 * Assign an EXISTING beekeeper (must be a descendant) to an apiary the caller
 * manages. Re-activates a revoked assignment instead of duplicating it.
 */
router.post('/assignments', async (req, res) => {
    try {
        const { apiaryId, userId, permission = 'MANAGER' } = req.body || {};
        if (!apiaryId || !userId) return res.status(400).json({ message: 'apiaryId et userId requis' });
        if (!['MANAGER', 'VIEWER'].includes(permission)) {
            return res.status(400).json({ message: 'Permission invalide' });
        }

        const target = await User.findOne({ _id: userId, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Utilisateur introuvable' });

        if (!(await canAssignApiary(req.user, apiaryId, userId))) {
            return res.status(403).json({ message: 'Assignation non autorisée' });
        }

        const existing = await ApiaryAssignment.findOne({ apiaryId, userId });
        let assignment;
        if (existing) {
            existing.status = 'ACTIVE';
            existing.permission = permission;
            existing.revokedAt = null;
            existing.assignedById = req.user._id;
            assignment = await existing.save();
        } else {
            assignment = await ApiaryAssignment.create({
                apiaryId, userId, permission, assignedById: req.user._id,
            });
        }

        await audit(req, 'APIARY_ASSIGNED', {
            entityType: 'ApiaryAssignment', entityId: assignment._id,
            metadata: { apiaryId, userId, permission },
        });
        res.status(201).json(assignment);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// POST /api/admin/assignments/:id/revoke — the assigner, the apiary owner, or a super-admin.
router.post('/assignments/:id/revoke', async (req, res) => {
    try {
        const assignment = await ApiaryAssignment.findById(req.params.id);
        if (!assignment || assignment.status === 'REVOKED') {
            return res.status(404).json({ message: 'Assignation introuvable' });
        }
        const allowed = req.user.role === 'SUPER_ADMIN'
            || String(assignment.assignedById) === String(req.user._id)
            || (await canDeleteApiary(req.user, assignment.apiaryId));
        if (!allowed) return res.status(403).json({ message: 'Révocation non autorisée' });

        assignment.status = 'REVOKED';
        assignment.revokedAt = new Date();
        await assignment.save();
        await audit(req, 'APIARY_REVOKED', { entityType: 'ApiaryAssignment', entityId: assignment._id });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

/**
 * POST /api/admin/users/:id/suspend — emergency stop + hard-delete.
 * Super-admin, or a manager over one of their descendants. The user, their
 * assignments, and refresh tokens are permanently removed.
 */
router.post('/users/:id/suspend', async (req, res) => {
    try {
        const target = await User.findOne({ _id: req.params.id, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Utilisateur introuvable' });
        if (target.role === 'SUPER_ADMIN') return res.status(403).json({ message: 'Impossible de suspendre un super-admin' });

        const allowed = req.user.role === 'SUPER_ADMIN' || (await isDescendant(req.user._id, target._id));
        if (!allowed) return res.status(403).json({ message: 'Action non autorisée' });

        // Audit before deletion so the record persists
        await audit(req, 'USER_SUSPENDED', { entityType: 'User', entityId: target._id, metadata: { hard: true } });

        // Hard-delete: user + assignments + refresh tokens
        const RefreshToken = require('../models/RefreshToken');
        await ApiaryAssignment.deleteMany({ userId: target._id });
        await RefreshToken.deleteMany({ userId: target._id });
        await User.deleteOne({ _id: target._id });

        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// POST /api/admin/users/:id/reactivate — reverse a suspension.
router.post('/users/:id/reactivate', async (req, res) => {
    try {
        const target = await User.findOne({ _id: req.params.id, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Utilisateur introuvable' });

        const allowed = req.user.role === 'SUPER_ADMIN' || (await isDescendant(req.user._id, target._id));
        if (!allowed) return res.status(403).json({ message: 'Action non autorisée' });

        target.status = 'ACTIVE';
        await target.save();
        await audit(req, 'USER_REACTIVATED', { entityType: 'User', entityId: target._id });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

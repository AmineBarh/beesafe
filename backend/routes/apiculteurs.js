const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Rucher = require('../models/Rucher');
const ApiaryAssignment = require('../models/ApiaryAssignment');
const Invitation = require('../models/Invitation');
const { canManageApiary, isDescendant } = require('../services/authz');
const { uniqueInviteCode } = require('../services/tokens');
const { audit } = require('../services/audit');

const INVITE_TTL_DAYS = Number(process.env.INVITE_TTL_DAYS || 7);

function displayName(u) {
    return [u.prenom, u.nom].filter(Boolean).join(' ').trim() || u.email;
}

// Apiaries a given user can reach (owned + actively assigned).
async function apiariesForUser(userId) {
    const assignments = await ApiaryAssignment.find({ userId, status: 'ACTIVE' }).select('apiaryId').lean();
    const assignedIds = assignments.map((a) => a.apiaryId);
    const ruchers = await Rucher.find(
        { $or: [{ proprietaireId: userId }, { _id: { $in: assignedIds } }], deletedAt: null },
        { nom: 1, 'localisation.adresse': 1 }
    ).lean();
    return ruchers;
}

// @route   GET /api/apiculteurs
// @desc    The caller's team: real members (descendants / all for super-admin) + pending invites.
router.get('/', async (req, res) => {
    try {
        const query = req.user.role === 'SUPER_ADMIN'
            ? { role: 'USER', deletedAt: null }
            : { parentId: req.user._id, deletedAt: null };
        const users = await User.find(query).lean();

        const members = await Promise.all(users.map(async (u) => ({
            _id: u._id,
            nom: u.nom, prenom: u.prenom, email: u.email, telephone: u.telephone,
            role: u.role, status: u.status,
            displayName: displayName(u),
            ruchers: await apiariesForUser(u._id),
        })));

        // Pending invitations the caller created — shown as PENDING entries.
        const invites = await Invitation.find({ invitedById: req.user._id, status: 'PENDING' })
            .select('-tokenHash').lean();
        const pending = invites.map((inv) => ({
            _id: inv._id,
            nom: inv.nom, prenom: inv.prenom, email: inv.email,
            status: 'PENDING', isInvite: true,
            code: inv.code, // so the manager can re-copy it anytime
            displayName: displayName(inv),
            ruchers: [],
        }));

        res.json([...members, ...pending]);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   GET /api/apiculteurs/by-rucher/:rucherId
// @desc    Users with an active assignment to this apiary (legacy picker support).
router.get('/by-rucher/:rucherId', async (req, res) => {
    try {
        const assignments = await ApiaryAssignment.find({
            apiaryId: req.params.rucherId, status: 'ACTIVE',
        }).select('userId').lean();
        const users = await User.find({
            _id: { $in: assignments.map((a) => a.userId) }, deletedAt: null,
        }).lean();
        res.json(users.map((u) => ({ ...u, displayName: displayName(u) })));
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// @route   POST /api/apiculteurs
// @desc    "Add a beekeeper" = create an INVITATION. Returns a one-time link to share.
//          The manager never sets the new user's password.
router.post('/', async (req, res) => {
    try {
        const email = String(req.body?.email || '').toLowerCase().trim();
        const { nom = '', prenom = '', rucherIds = [], permission = 'MANAGER' } = req.body || {};
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            return res.status(400).json({ message: 'Email invalide' });
        }

        if (await User.findOne({ email, deletedAt: null })) {
            return res.status(409).json({
                message: 'Un compte existe déjà pour cet email — assignez-le plutôt à un rucher.',
                existingUser: true,
            });
        }

        // Must manage every apiary being handed over; the invitee becomes a descendant.
        for (const apiaryId of rucherIds) {
            if (!(await canManageApiary(req.user, apiaryId))) {
                return res.status(403).json({ message: 'Vous ne gérez pas un des ruchers sélectionnés' });
            }
        }

        await Invitation.updateMany({ email, status: 'PENDING' }, { $set: { status: 'REVOKED' } });

        const code = await uniqueInviteCode(Invitation);
        const invitation = await Invitation.create({
            email, nom, prenom,
            invitedById: req.user._id,
            parentId: req.user._id,
            roleToGrant: 'USER',
            apiaryIds: rucherIds,
            permission,
            code,
            expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
        });

        await audit(req, 'INVITATION_CREATED', {
            entityType: 'Invitation', entityId: invitation._id, metadata: { email, rucherIds },
        });

        // Short code shown on the manager's screen (with a copy button) to hand over.
        res.status(201).json({
            invited: true,
            email,
            code,
            expiresAt: invitation.expiresAt,
        });
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

// @route   PUT /api/apiculteurs/:id
// @desc    Update a team member's profile AND optionally sync apiary assignments.
router.put('/:id', async (req, res) => {
    try {
        const target = await User.findOne({ _id: req.params.id, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Apiculteur non trouvé' });

        const allowed = req.user.role === 'SUPER_ADMIN' || (await isDescendant(req.user._id, target._id));
        if (!allowed) return res.status(403).json({ message: 'Modification non autorisée' });

        const { nom, prenom, telephone, rucherIds } = req.body;
        if (nom !== undefined) target.nom = nom;
        if (prenom !== undefined) target.prenom = prenom;
        if (telephone !== undefined) target.telephone = telephone;
        await target.save();

        // ── Sync apiary assignments when rucherIds is provided ──────────────
        if (Array.isArray(rucherIds)) {
            const currentAssignments = await ApiaryAssignment.find({
                userId: target._id, status: 'ACTIVE',
            }).lean();
            const currentIds = new Set(currentAssignments.map(a => String(a.apiaryId)));
            const desiredIds = new Set(rucherIds.map(String));

            // Assign new apiaries
            for (const apiaryId of desiredIds) {
                if (currentIds.has(apiaryId)) continue; // already assigned
                if (!(await canManageApiary(req.user, apiaryId))) continue; // skip unauthorized

                const existing = await ApiaryAssignment.findOne({ apiaryId, userId: target._id });
                if (existing) {
                    existing.status = 'ACTIVE';
                    existing.revokedAt = null;
                    existing.assignedById = req.user._id;
                    await existing.save();
                } else {
                    await ApiaryAssignment.create({
                        apiaryId, userId: target._id,
                        assignedById: req.user._id, permission: 'MANAGER',
                    });
                }
                await audit(req, 'APIARY_ASSIGNED', {
                    entityType: 'ApiaryAssignment', metadata: { apiaryId, userId: target._id },
                });
            }

            // Revoke removed apiaries
            for (const assignment of currentAssignments) {
                if (desiredIds.has(String(assignment.apiaryId))) continue; // still wanted
                if (!(await canManageApiary(req.user, assignment.apiaryId))) continue; // skip unauthorized
                await ApiaryAssignment.findByIdAndUpdate(assignment._id, {
                    $set: { status: 'REVOKED', revokedAt: new Date() },
                });
                await audit(req, 'APIARY_REVOKED', {
                    entityType: 'ApiaryAssignment', entityId: assignment._id,
                });
            }
        }

        res.json({ ...target.toObject(), displayName: displayName(target) });
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});


// @route   DELETE /api/apiculteurs/:id
// @desc    Remove a team member (hard-delete) or revoke+delete a pending invitation.
//          Inspections stay intact — they store apiculteurNom as a snapshot string.
router.delete('/:id', async (req, res) => {
    try {
        // Pending invitation? Hard-delete it.
        const invite = await Invitation.findById(req.params.id);
        if (invite) {
            if (String(invite.invitedById) !== String(req.user._id) && req.user.role !== 'SUPER_ADMIN') {
                return res.status(403).json({ message: 'Non autorisé' });
            }
            await Invitation.deleteOne({ _id: invite._id });
            return res.json({ message: 'Invitation supprimée.' });
        }

        const target = await User.findOne({ _id: req.params.id, deletedAt: null });
        if (!target) return res.status(404).json({ message: 'Apiculteur non trouvé' });
        if (target.role === 'SUPER_ADMIN') return res.status(403).json({ message: 'Impossible de supprimer un super-admin' });

        const allowed = req.user.role === 'SUPER_ADMIN' || (await isDescendant(req.user._id, target._id));
        if (!allowed) return res.status(403).json({ message: 'Suppression non autorisée' });

        const name = displayName(target);

        // Hard-delete: user + assignments + refresh tokens
        await audit(req, 'USER_DELETED', { entityType: 'User', entityId: target._id, metadata: { hard: true } });
        const RefreshToken = require('../models/RefreshToken');
        await ApiaryAssignment.deleteMany({ userId: target._id });
        await RefreshToken.deleteMany({ userId: target._id });
        await User.deleteOne({ _id: target._id });

        res.json({ message: `Apiculteur "${name}" supprimé.` });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;

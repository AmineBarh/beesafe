const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Invitation = require('../models/Invitation');
const ApiaryAssignment = require('../models/ApiaryAssignment');
const { canManageApiary } = require('../services/authz');
const { signAccessToken, issueRefreshToken, uniqueInviteCode } = require('../services/tokens');
const { audit } = require('../services/audit');

const normalizeCode = (c) => String(c || '').toUpperCase().trim();

const INVITE_TTL_DAYS = Number(process.env.INVITE_TTL_DAYS || 7);

// ── Authed router: a manager creates / lists / revokes invitations ─────────────
const authedRouter = express.Router();

/**
 * POST /api/invitations
 * Body: { email, nom?, prenom?, apiaryIds?: [], permission?: 'MANAGER'|'VIEWER' }
 * Returns the one-time raw token exactly once — share it as a link. Only the
 * hash is stored. The new user becomes a direct child of the inviter.
 */
authedRouter.post('/', async (req, res) => {
    try {
        const email = String(req.body?.email || '').toLowerCase().trim();
        const { nom = '', prenom = '', apiaryIds = [], permission = 'MANAGER' } = req.body || {};
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            return res.status(400).json({ message: 'Email invalide' });
        }
        if (!['MANAGER', 'VIEWER'].includes(permission)) {
            return res.status(400).json({ message: 'Permission invalide' });
        }

        // Existing account? Don't create a duplicate — the manager should assign instead.
        const existing = await User.findOne({ email, deletedAt: null });
        if (existing) {
            return res.status(409).json({
                message: 'Un compte existe déjà pour cet email — utilisez « assigner un apiculteur existant ».',
                existingUser: true,
            });
        }

        // The inviter must be able to manage every apiary they want to hand over,
        // and the new user will be their descendant (direct child) by construction.
        for (const apiaryId of apiaryIds) {
            if (!(await canManageApiary(req.user, apiaryId))) {
                return res.status(403).json({ message: 'Vous ne gérez pas un des ruchers sélectionnés' });
            }
        }

        // Supersede any prior pending invites for the same email.
        await Invitation.updateMany(
            { email, status: 'PENDING' },
            { $set: { status: 'REVOKED' } }
        );

        const code = await uniqueInviteCode(Invitation);
        const invitation = await Invitation.create({
            email, nom, prenom,
            invitedById: req.user._id,
            parentId: req.user._id,
            roleToGrant: 'USER',
            apiaryIds,
            permission,
            code,
            expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
        });

        await audit(req, 'INVITATION_CREATED', {
            entityType: 'Invitation', entityId: invitation._id, metadata: { email, apiaryIds, permission },
        });

        return res.status(201).json({
            invitationId: invitation._id,
            email,
            code,
            expiresAt: invitation.expiresAt,
        });
    } catch (err) {
        console.error('[Invite] create error:', err);
        return res.status(500).json({ message: 'Erreur serveur' });
    }
});

// GET /api/invitations — pending invites the caller created.
authedRouter.get('/', async (req, res) => {
    try {
        const invites = await Invitation.find({ invitedById: req.user._id, status: 'PENDING' })
            .select('-tokenHash').sort({ createdAt: -1 }).lean();
        res.json(invites);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// POST /api/invitations/:id/revoke
authedRouter.post('/:id/revoke', async (req, res) => {
    try {
        const invite = await Invitation.findOne({ _id: req.params.id, invitedById: req.user._id });
        if (!invite) return res.status(404).json({ message: 'Invitation non trouvée' });
        if (invite.status === 'PENDING') {
            invite.status = 'REVOKED';
            await invite.save();
            await audit(req, 'INVITATION_REVOKED', { entityType: 'Invitation', entityId: invite._id });
        }
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// ── Public router: the invitee validates + accepts (NOT logged in yet) ─────────
const publicRouter = express.Router();

// GET /api/invitations/validate/:token — inspect a code before accepting.
publicRouter.get('/validate/:token', async (req, res) => {
    try {
        const invite = await Invitation.findOne({
            code: normalizeCode(req.params.token),
            status: 'PENDING',
            expiresAt: { $gt: new Date() },
        }).lean();
        if (!invite) return res.status(404).json({ valid: false, message: 'Code invalide ou expiré' });

        const inviter = await User.findById(invite.invitedById).lean();
        res.json({
            valid: true,
            email: invite.email,            // pre-filled + locked on the accept screen
            nom: invite.nom,
            prenom: invite.prenom,
            apiaryCount: invite.apiaryIds.length,
            invitedBy: inviter ? [inviter.prenom, inviter.nom].filter(Boolean).join(' ').trim() || inviter.email : null,
        });
    } catch (err) {
        res.status(500).json({ valid: false, message: 'Erreur serveur' });
    }
});

// POST /api/invitations/accept — set your own password, activate the account.
publicRouter.post('/accept', async (req, res) => {
    try {
        const { token, password, nom, prenom } = req.body || {};
        if (!token || !password) return res.status(400).json({ message: 'Code et mot de passe requis' });
        if (password.length < 12) return res.status(400).json({ message: 'Mot de passe : 12 caractères minimum' });

        // Peek (not yet consumed) to guard the existing-email case cleanly.
        const peek = await Invitation.findOne({
            code: normalizeCode(token), status: 'PENDING', expiresAt: { $gt: new Date() },
        });
        if (!peek) return res.status(400).json({ message: 'Code invalide, expiré ou déjà utilisé' });

        if (await User.findOne({ email: peek.email, deletedAt: null })) {
            return res.status(409).json({ message: 'Un compte existe déjà pour cet email' });
        }

        // Atomically consume the invite (single-use): only one accept can flip it.
        const invite = await Invitation.findOneAndUpdate(
            { _id: peek._id, status: 'PENDING', expiresAt: { $gt: new Date() } },
            { $set: { status: 'ACCEPTED', acceptedAt: new Date() } },
            { new: true }
        );
        if (!invite) return res.status(400).json({ message: 'Lien déjà utilisé' });

        try {
            const user = await User.create({
                email: invite.email,
                passwordHash: await bcrypt.hash(password, 12),
                nom: nom || invite.nom || invite.email.split('@')[0],
                prenom: prenom || invite.prenom || '',
                role: 'USER',
                status: 'ACTIVE',
                parentId: invite.parentId,
                createdById: invite.invitedById,
            });

            for (const apiaryId of invite.apiaryIds) {
                await ApiaryAssignment.create({
                    apiaryId,
                    userId: user._id,
                    assignedById: invite.invitedById,
                    permission: invite.permission,
                });
            }

            await audit(req, 'INVITATION_ACCEPTED', { actorId: user._id, entityType: 'User', entityId: user._id });

            const accessToken = signAccessToken(user);
            const refreshToken = await issueRefreshToken(user, req);

            // Invitation fully consumed — hard-delete the ticket from the DB.
            await Invitation.deleteOne({ _id: invite._id });

            return res.status(201).json({ token: accessToken, refreshToken, user: user.toSafeJSON() });
        } catch (inner) {
            // Roll the invite back so the link isn't burned on a transient failure.
            invite.status = 'PENDING';
            invite.acceptedAt = null;
            await invite.save();
            console.error('[Invite] accept provisioning error:', inner);
            return res.status(500).json({ message: 'Erreur lors de la création du compte' });
        }
    } catch (err) {
        console.error('[Invite] accept error:', err);
        return res.status(500).json({ message: 'Erreur serveur' });
    }
});

module.exports = { authedRouter, publicRouter };

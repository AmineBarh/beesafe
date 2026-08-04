const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const {
    signAccessToken, issueRefreshToken, consumeRefreshToken,
    rotateRefreshToken, revokeRefreshToken,
} = require('../services/tokens');
const { audit } = require('../services/audit');

// Same generic message for both "no such user" and "wrong password" so an
// attacker cannot enumerate which emails have accounts.
const GENERIC_LOGIN_ERR = { message: 'Email ou mot de passe invalide' };

function authResponse(user, accessToken, refreshToken) {
    return { token: accessToken, refreshToken, user: user.toSafeJSON() };
}

/**
 * POST /api/auth/register — BOOTSTRAP ONLY.
 * Open self-registration is disabled: users are onboarded via invitations. This
 * endpoint only works to create the very FIRST account (the super-admin) when the
 * database has no users yet; afterwards it returns 403.
 */
router.post('/register', async (req, res) => {
    try {
        const { email, password, nom, prenom } = req.body || {};
        if (!email || !password) {
            return res.status(400).json({ message: 'Email et mot de passe requis' });
        }
        if (password.length < 12) {
            return res.status(400).json({ message: 'Mot de passe : 12 caractères minimum' });
        }

        const userCount = await User.countDocuments();
        if (userCount > 0) {
            return res.status(403).json({ message: 'Inscription libre désactivée — utilisez une invitation.' });
        }

        const passwordHash = await bcrypt.hash(password, 12);
        const user = await User.create({
            email: String(email).toLowerCase().trim(),
            passwordHash,
            nom: nom || 'Admin',
            prenom: prenom || '',
            role: 'SUPER_ADMIN',
            status: 'ACTIVE',
        });

        const accessToken = signAccessToken(user);
        const refreshToken = await issueRefreshToken(user, req);
        await audit(req, 'BOOTSTRAP_SUPERADMIN_CREATED', { actorId: user._id, entityType: 'User', entityId: user._id });
        return res.status(201).json(authResponse(user, accessToken, refreshToken));
    } catch (err) {
        console.error('[AUTH] register error:', err);
        return res.status(500).json({ message: 'Erreur serveur' });
    }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (!email || !password) {
            return res.status(400).json({ message: 'Email et mot de passe requis' });
        }

        const user = await User.findOne({ email: String(email).toLowerCase().trim() });
        if (!user || !user.passwordHash || user.deletedAt) {
            await audit(req, 'LOGIN_FAILURE', { metadata: { email, reason: 'no-user' } });
            return res.status(400).json(GENERIC_LOGIN_ERR);
        }
        if (user.status !== 'ACTIVE') {
            await audit(req, 'LOGIN_FAILURE', { actorId: user._id, metadata: { reason: user.status } });
            return res.status(403).json({ message: 'Compte inactif ou suspendu' });
        }

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
            await audit(req, 'LOGIN_FAILURE', { actorId: user._id, metadata: { reason: 'bad-password' } });
            return res.status(400).json(GENERIC_LOGIN_ERR);
        }

        const accessToken = signAccessToken(user);
        const refreshToken = await issueRefreshToken(user, req);
        await audit(req, 'LOGIN_SUCCESS', { actorId: user._id });
        return res.status(200).json(authResponse(user, accessToken, refreshToken));
    } catch (err) {
        console.error('[AUTH] login error:', err);
        return res.status(500).json({ message: 'Erreur serveur' });
    }
});

/**
 * POST /api/auth/refresh — rotate the refresh token, mint a new access token.
 * Body: { refreshToken }. Rejects unknown/expired/revoked tokens and sessions
 * whose user is no longer ACTIVE or whose tokenVersion moved on.
 */
router.post('/refresh', async (req, res) => {
    try {
        const { refreshToken } = req.body || {};
        const record = await consumeRefreshToken(refreshToken);
        if (!record) return res.status(401).json({ message: 'Refresh token invalide' });

        const user = await User.findById(record.userId);
        if (!user || user.deletedAt || user.status !== 'ACTIVE') {
            return res.status(401).json({ message: 'Session invalide' });
        }

        const newRefresh = await rotateRefreshToken(record, user, req);
        const accessToken = signAccessToken(user);
        return res.status(200).json(authResponse(user, accessToken, newRefresh));
    } catch (err) {
        console.error('[AUTH] refresh error:', err);
        return res.status(500).json({ message: 'Erreur serveur' });
    }
});

// POST /api/auth/logout — revoke the presented refresh token.
router.post('/logout', async (req, res) => {
    try {
        const { refreshToken } = req.body || {};
        if (refreshToken) await revokeRefreshToken(refreshToken);
        return res.status(200).json({ ok: true });
    } catch (err) {
        return res.status(200).json({ ok: true }); // logout should always succeed client-side
    }
});

module.exports = router;

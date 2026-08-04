const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const RefreshToken = require('../models/RefreshToken');

/**
 * Access + refresh token management.
 *   - Access token: short-lived JWT (15 min) carrying uid, role, tv (tokenVersion).
 *   - Refresh token: opaque 32-byte random string, stored only as a SHA-256 hash,
 *     rotated on every use (old one revoked, new one issued).
 */

const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_TTL_DAYS = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);

function hashToken(raw) {
    return crypto.createHash('sha256').update(raw).digest('hex');
}

// Short human-friendly invite code. Excludes ambiguous letters (I, O) for
// readability. 5 chars from a 24-letter set ≈ 8M combinations — fine given
// single-use, short expiry, and a rate-limited accept endpoint.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function generateInviteCode(len = 5) {
    let out = '';
    const bytes = crypto.randomBytes(len);
    for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return out;
}

/** Generate a code guaranteed unique among currently-pending invitations. */
async function uniqueInviteCode(InvitationModel) {
    for (let attempt = 0; attempt < 10; attempt++) {
        const code = generateInviteCode();
        const clash = await InvitationModel.exists({ code, status: 'PENDING' });
        if (!clash) return code;
    }
    // Extremely unlikely; fall back to a 6-char code.
    return generateInviteCode(6);
}

function signAccessToken(user) {
    return jwt.sign(
        { uid: String(user._id), role: user.role, tv: user.tokenVersion },
        process.env.JWT_SECRET,
        { expiresIn: ACCESS_TTL }
    );
}

async function issueRefreshToken(user, req) {
    const raw = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
    await RefreshToken.create({
        userId: user._id,
        tokenHash: hashToken(raw),
        expiresAt,
        userAgent: req?.headers?.['user-agent'] || null,
        ip: req?.ip || null,
    });
    return raw;
}

/**
 * Verify + rotate a refresh token. Returns { record } on success (caller then
 * issues a fresh pair) or null if the token is unknown/expired/revoked.
 */
async function consumeRefreshToken(raw) {
    if (!raw) return null;
    const record = await RefreshToken.findOne({ tokenHash: hashToken(raw) });
    if (!record) return null;
    if (record.revokedAt || record.expiresAt < new Date()) return null;
    return record;
}

async function rotateRefreshToken(oldRecord, user, req) {
    const newRaw = await issueRefreshToken(user, req);
    oldRecord.revokedAt = new Date();
    oldRecord.replacedById = (await RefreshToken.findOne({ tokenHash: hashToken(newRaw) }).select('_id'))._id;
    await oldRecord.save();
    return newRaw;
}

async function revokeRefreshToken(raw) {
    const record = await RefreshToken.findOne({ tokenHash: hashToken(raw) });
    if (record && !record.revokedAt) {
        record.revokedAt = new Date();
        await record.save();
    }
}

module.exports = {
    hashToken,
    generateInviteCode,
    uniqueInviteCode,
    signAccessToken,
    issueRefreshToken,
    consumeRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken,
    REFRESH_TTL_DAYS,
};

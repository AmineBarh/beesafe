const mongoose = require('mongoose');

/**
 * Rotating refresh tokens. The access token is short-lived (15 min); the refresh
 * token is long-lived and stored ONLY as a SHA-256 hash. On each use it is
 * rotated: the old one is revoked (replacedById points at the successor), which
 * makes stolen-token replay detectable. A user's tokens are all invalidated when
 * their User.tokenVersion is bumped (password change, suspension, forced logout).
 */
const RefreshTokenSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedById: { type: mongoose.Schema.Types.ObjectId, ref: 'RefreshToken', default: null },
    userAgent: { type: String, default: null },
    ip: { type: String, default: null },
}, { timestamps: true });

RefreshTokenSchema.index({ tokenHash: 1 });
RefreshTokenSchema.index({ userId: 1 });
// TTL: let Mongo drop expired tokens automatically.
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RefreshToken', RefreshTokenSchema);

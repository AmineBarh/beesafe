const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Access-token gate. Verifies the short-lived JWT, then loads the user and
 * confirms they are still ACTIVE and their token version matches (so suspension,
 * password change or forced logout instantly invalidates old sessions).
 *
 * Sets:
 *   req.user   — the Mongoose user document (source of truth for authz)
 *   req.userId — string id, kept for backward-compat with existing routes
 *
 * Supports the `?token=` query param for the SSE stream, like the old middleware.
 */
async function requireAuth(req, res, next) {
    let token = req.query.token;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7);
    }
    if (!token) {
        return res.status(401).json({ error: 'Unauthorized: missing token' });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
        console.error('[AUTH] JWT_SECRET is not configured');
        return res.status(500).json({ error: 'Internal server error: auth configuration missing' });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, secret);
    } catch (err) {
        return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
    }

    // Accept both the new (uid) and any legacy (userId) claim shape.
    const uid = decoded.uid || decoded.userId;
    if (!uid) return res.status(401).json({ error: 'Unauthorized: malformed token' });

    const user = await User.findById(uid);
    if (!user || user.deletedAt) {
        return res.status(401).json({ error: 'Unauthorized: account not found' });
    }
    if (user.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Compte inactif ou suspendu' });
    }
    // tokenVersion check (only enforced for new-style tokens that carry tv)
    if (typeof decoded.tv === 'number' && decoded.tv !== user.tokenVersion) {
        return res.status(401).json({ error: 'Unauthorized: session invalidated' });
    }

    req.user = user;
    req.userId = String(user._id);
    next();
}

/** Route guard: require one of the given roles (e.g. requireRole('SUPER_ADMIN')). */
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Accès refusé' });
        }
        next();
    };
}

module.exports = requireAuth;
module.exports.requireAuth = requireAuth;
module.exports.requireRole = requireRole;

const jwt = require('jsonwebtoken');

const jwtAuth = (req, res, next) => {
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
        console.error('[AUTH] JWT_SECRET is not configured in environment variables');
        return res.status(500).json({ error: 'Internal server error: auth configuration missing' });
    }

    try {
        const decoded = jwt.verify(token, secret);
        req.userId = decoded.userId;
        next();
    } catch (err) {
        console.warn(`[AUTH] Rejected request to ${req.path} - invalid or expired token: ${err.message}`);
        return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
    }
};

module.exports = jwtAuth;

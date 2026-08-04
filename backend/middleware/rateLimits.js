const rateLimit = require('express-rate-limit');

/**
 * Rate limiters. `authLimiter` is tight — it guards the credential + token
 * endpoints (login, bootstrap register, refresh, invite accept) against
 * brute-force and abuse. `apiLimiter` is a looser blanket cap for the rest.
 */

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 min
    max: 20,                  // 20 attempts / IP / window
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Trop de tentatives — réessayez plus tard.' },
});

const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 min
    max: 300,            // generous; telemetry polling is frequent
    standardHeaders: true,
    legacyHeaders: false,
});

module.exports = { authLimiter, apiLimiter };

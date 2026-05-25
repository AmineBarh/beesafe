/**
 * API Key authentication middleware for the ingestion route.
 * Compares the x-api-key header against INGEST_API_KEY from .env.
 * Applied ONLY to POST /api/ingest/batch — not to app-facing routes.
 */
const apiKeyAuth = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    const expectedKey = process.env.INGEST_API_KEY;

    if (!expectedKey) {
        console.warn('[AUTH] INGEST_API_KEY not set in .env — ingestion is unprotected!');
        return next();
    }

    if (!apiKey || apiKey !== expectedKey) {
        console.warn(`[AUTH] Rejected ingestion request from ${req.ip} — invalid API key`);
        return res.status(401).json({ error: 'Unauthorized: invalid or missing x-api-key' });
    }

    next();
};

module.exports = apiKeyAuth;

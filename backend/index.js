const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./db');
const { authLimiter, apiLimiter } = require('./middleware/rateLimits');

const path = require('path');

require('dotenv').config();

const app = express();

// Trust the reverse proxy so req.ip / rate-limit keys are the real client IP.
app.set('trust proxy', 1);

// ── Security middleware ─────────────────────────────────────────────────────
app.use(helmet());

// Strict CORS: allow only the configured web origin(s). Native mobile requests
// send no Origin header, so they are always allowed. Set CORS_ORIGINS in .env
// (comma-separated) for the web build; if unset, fall back to permissive (dev).
const allowedOrigins = (process.env.CORS_ORIGINS || '')
    .split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
    origin(origin, cb) {
        if (!origin) return cb(null, true);                 // mobile / server-to-server
        if (allowedOrigins.length === 0) return cb(null, true); // dev fallback
        return cb(null, allowedOrigins.includes(origin));
    },
    credentials: true,
}));

app.use(express.json({ limit: '1mb' })); // reject oversized JSON bodies
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Blanket rate limit on the whole API surface.
app.use('/api', apiLimiter);

// Routes
const authRoutes = require('./routes/auth');
const ingestRoutes = require('./routes/ingest');
const requireAuth = require('./middleware/requireAuth');

const invitations = require('./routes/invitations');

// Tight rate limit on credential + token endpoints (brute-force protection).
app.use('/api/auth', authLimiter);
app.use('/api/invitations/accept', authLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/ingest', ingestRoutes);

// Public invitation endpoints (validate/accept) — the invitee is NOT logged in
// yet, so these must sit BEFORE the auth guard.
app.use('/api/invitations', invitations.publicRouter);

// Protect all subsequent /api routes: verify token AND load the user (status +
// tokenVersion checks live in requireAuth). Every downstream route gets req.user.
app.use('/api', requireAuth);

// Authed invitation endpoints (create/list/revoke) — after the guard.
app.use('/api/invitations', invitations.authedRouter);

// Hierarchy + assignment management (team, assign existing, revoke, suspend).
app.use('/api/admin', require('./routes/admin'));

// Current authenticated user (handy for the app to render "connecté en tant que…").
app.get('/api/me', (req, res) => res.json({ user: req.user.toSafeJSON() }));

const ruchesRoutes = require('./routes/ruches');
const interventionsRoutes = require('./routes/interventions');
const mesuresRoutes = require('./routes/mesures');
const ruchersRoutes = require('./routes/ruchers');
const batchesRoutes = require('./routes/batches');
const healthRoutes = require('./routes/health');
const apiculteursRoutes = require('./routes/apiculteurs');

app.use('/api/ruches', ruchesRoutes);
app.use('/api/interventions', interventionsRoutes);
app.use('/api/mesures', mesuresRoutes);
app.use('/api/ruchers', ruchersRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/apiculteurs', apiculteursRoutes);
app.use('/api/stream', require('./routes/stream'));
app.use('/api/weather', require('./routes/weather'));
app.use('/api/voice', require('./routes/voice'));


const PORT = process.env.PORT || 3000;

// Startup sequence
const start = async () => {
    try {
        // 1. Connect to MongoDB first
        await connectDB();

        // 1b. Seed the super-admin into the unified User model if not present.
        const User = require('./models/User');
        const bcrypt = require('bcryptjs');
        const defaultEmail = (process.env.SEED_EMAIL || '').toLowerCase().trim();
        const defaultPassword = process.env.SEED_PASSWORD;
        try {
            if (!defaultEmail || !defaultPassword || defaultPassword.length < 12) {
                console.warn('[SEED] SEED_PASSWORD missing or < 12 chars — skipping user seeding');
            } else {
                let user = await User.findOne({ email: defaultEmail });
                if (!user) {
                    await User.create({
                        email: defaultEmail,
                        passwordHash: await bcrypt.hash(defaultPassword, 12),
                        nom: 'Admin',
                        prenom: '',
                        role: 'SUPER_ADMIN',
                        status: 'ACTIVE',
                    });
                    console.log(`[SEED] Created super-admin on startup: ${defaultEmail}`);
                } else if (user.role !== 'SUPER_ADMIN' || user.status !== 'ACTIVE') {
                    user.role = 'SUPER_ADMIN';
                    user.status = 'ACTIVE';
                    await user.save();
                    console.log(`[SEED] Promoted existing user to super-admin: ${defaultEmail}`);
                } else {
                    console.log(`[SEED] Super-admin ${defaultEmail} already present`);
                }
            }
        } catch (seedErr) {
            console.error('[SEED] Failed to seed super-admin on startup:', seedErr.message);
        }

        // 2. Start Express server (no MQTT — measurements ingested via HTTP only)
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`Server running on port ${PORT} (bound to 0.0.0.0)`);
            console.log('Ingestion path: Gateway → HTTP POST /api/ingest/batch → DB + SSE');
        });

    } catch (error) {
        console.error('Critical failure during startup:', error.message);
        process.exit(1);
    }
};

start();

const mongoose = require('mongoose');
const connectDB = require('../db');
const AuthUser = require('../models/AuthUser');
const User = require('../models/User');
require('dotenv').config();

/**
 * One-time migration from the old split model (AuthUser = login, User = directory)
 * into the unified User model.
 *
 * For every AuthUser (matched by email):
 *   - if a User directory record already exists → attach the (already bcrypt-
 *     hashed) password to it as passwordHash, map its old role, mark ACTIVE.
 *   - otherwise → create a new ACTIVE User from the login record.
 *
 * The AuthUser password is copied verbatim (it is already a bcrypt hash) — never
 * re-hashed. Run once, then the AuthUser collection can be retired.
 *
 *   node scripts/migrateAuthUsers.js
 */
const ROLE_MAP = { admin: 'SUPER_ADMIN', apiculteur: 'USER' };

async function migrate() {
    try {
        await connectDB();
        const authUsers = await AuthUser.find().lean();
        console.log(`[MIGRATE] ${authUsers.length} AuthUser record(s) found`);

        let created = 0, updated = 0;
        for (const au of authUsers) {
            const email = (au.email || '').toLowerCase().trim();
            if (!email) continue;

            const existing = await User.findOne({ email });
            if (existing) {
                if (!existing.passwordHash) existing.passwordHash = au.password; // already hashed
                if (existing.role !== 'SUPER_ADMIN' && existing.role !== 'USER') {
                    existing.role = ROLE_MAP[existing.role] || 'USER';
                }
                existing.status = 'ACTIVE';
                await existing.save();
                updated++;
            } else {
                await User.create({
                    email,
                    passwordHash: au.password, // already a bcrypt hash
                    nom: email.split('@')[0],
                    prenom: '',
                    role: 'USER',
                    status: 'ACTIVE',
                });
                created++;
            }
        }

        // Any legacy directory Users with an old-style role but no login → normalize role.
        const legacy = await User.find({ role: { $nin: ['SUPER_ADMIN', 'USER'] } });
        for (const u of legacy) {
            u.role = ROLE_MAP[u.role] || 'USER';
            await u.save();
        }

        console.log(`[MIGRATE] done — created ${created}, updated ${updated}, role-normalized ${legacy.length}`);
    } catch (err) {
        console.error('[MIGRATE] error:', err.message);
    } finally {
        await mongoose.disconnect();
        console.log('[MIGRATE] disconnected');
    }
}

migrate();

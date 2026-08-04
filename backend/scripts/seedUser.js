const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../db');
const User = require('../models/User');
require('dotenv').config();

/**
 * Seed the super-admin into the unified User model.
 * Idempotent: if the account already exists it is promoted to SUPER_ADMIN/ACTIVE
 * but its password is left untouched.
 */
const seed = async () => {
    try {
        await connectDB();

        const email = (process.env.SEED_EMAIL || '').toLowerCase().trim();
        const password = process.env.SEED_PASSWORD;

        if (!email || !password || password.length < 12) {
            console.warn('[SEED] SEED_PASSWORD missing or < 12 chars — skipping user seeding');
            return;
        }

        let user = await User.findOne({ email });
        if (user) {
            user.role = 'SUPER_ADMIN';
            user.status = 'ACTIVE';
            if (!user.passwordHash) user.passwordHash = await bcrypt.hash(password, 12);
            await user.save();
            console.log(`[SEED] Ensured super-admin: ${email}`);
        } else {
            await User.create({
                email,
                passwordHash: await bcrypt.hash(password, 12),
                nom: 'Admin',
                prenom: '',
                role: 'SUPER_ADMIN',
                status: 'ACTIVE',
            });
            console.log(`[SEED] Created super-admin: ${email}`);
        }
    } catch (err) {
        console.error('[SEED] Seeding error:', err.message);
    } finally {
        await mongoose.disconnect();
        console.log('[SEED] Database disconnected.');
    }
};

seed();

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../db');
const AuthUser = require('../models/AuthUser');
require('dotenv').config();

const seed = async () => {
    try {
        await connectDB();

        const email = process.env.SEED_EMAIL;
        const password = process.env.SEED_PASSWORD;

        if (!email || !password || password.length < 10) {
            console.warn('[SEED] SEED_PASSWORD missing or too weak — skipping user seeding');
            return;
        }

        const existing = await AuthUser.findOne({ email: email.toLowerCase() });
        if (existing) {
            console.log(`[SEED] User ${email} already exists.`);
        } else {
            const hashedPassword = await bcrypt.hash(password, 10);
            const user = new AuthUser({
                email: email.toLowerCase(),
                password: hashedPassword
            });
            await user.save();
            console.log(`[SEED] Created default user: ${email}`);
        }
    } catch (err) {
        console.error('[SEED] Seeding error:', err.message);
    } finally {
        await mongoose.disconnect();
        console.log('[SEED] Database disconnected.');
    }
};

seed();

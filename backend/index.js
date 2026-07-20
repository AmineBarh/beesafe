const express = require('express');
const cors = require('cors');
const connectDB = require('./db');
const mqtt = require('mqtt');
const { startMqttIngestion } = require('./services/mqttIngestion');

const path = require('path');

require('dotenv').config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Routes
const authRoutes = require('./routes/auth');
const ingestRoutes = require('./routes/ingest');
const jwtAuth = require('./middleware/jwtAuth');

app.use('/api/auth', authRoutes);
app.use('/api/ingest', ingestRoutes);

// Protect all subsequent /api routes with JWT authentication
app.use('/api', jwtAuth);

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


const PORT = process.env.PORT || 3000;

// Startup sequence
const start = async () => {
    try {
        // 1. Connect to MongoDB first
        await connectDB();

        // 1b. Seed default user if not exists
        const AuthUser = require('./models/AuthUser');
        const bcrypt = require('bcryptjs');
        const defaultEmail = process.env.SEED_EMAIL;
        const defaultPassword = process.env.SEED_PASSWORD;
        try {
            if (!defaultEmail || !defaultPassword || defaultPassword.length < 10) {
                console.warn('[SEED] SEED_PASSWORD missing or too weak — skipping user seeding');
            } else {
                const existing = await AuthUser.findOne({ email: defaultEmail.toLowerCase() });
                if (!existing) {
                    const hashedPassword = await bcrypt.hash(defaultPassword, 10);
                    const user = new AuthUser({
                        email: defaultEmail.toLowerCase(),
                        password: hashedPassword
                    });
                    await user.save();
                    console.log(`[SEED] Created default user on startup: ${defaultEmail}`);
                } else {
                    console.log(`[SEED] Default user ${defaultEmail} already exists`);
                }
            }
        } catch (seedErr) {
            console.error('[SEED] Failed to seed default user on startup:', seedErr.message);
        }

        // 2. Start Express server
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`Server running on port ${PORT} (bound to 0.0.0.0)`);
        });

        // 3. Connect MQTT client after DB is ready
        const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL || 'mqtt://localhost:1883';
        const mqttClient = mqtt.connect(MQTT_BROKER_URL);

        mqttClient.on('connect', () => {
            console.log('Backend connected to MQTT Broker');
            // 4. Initialize MQTT ingestion service
            startMqttIngestion(mqttClient);
        });

        mqttClient.on('error', (err) => {
            console.error('MQTT Connection Error:', err.message);
        });



    } catch (error) {
        console.error('Critical failure during startup:', error.message);
        process.exit(1);
    }
};

start();

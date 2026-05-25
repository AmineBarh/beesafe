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
const ruchesRoutes = require('./routes/ruches');
const interventionsRoutes = require('./routes/interventions');
const mesuresRoutes = require('./routes/mesures');
const ruchersRoutes = require('./routes/ruchers');
const ingestRoutes = require('./routes/ingest');
const batchesRoutes = require('./routes/batches');
const healthRoutes = require('./routes/health');

app.use('/api/ruches', ruchesRoutes);
app.use('/api/interventions', interventionsRoutes);
app.use('/api/mesures', mesuresRoutes);
app.use('/api/ruchers', ruchersRoutes);
app.use('/api/ingest', ingestRoutes);
app.use('/api/batches', batchesRoutes);
app.use('/api/health', healthRoutes);


const PORT = process.env.PORT || 3000;

// Startup sequence
const start = async () => {
    try {
        // 1. Connect to MongoDB first
        await connectDB();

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

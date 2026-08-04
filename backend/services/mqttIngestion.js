/**
 * MQTT Ingestion Service — DISABLED.
 *
 * Measurements are now ingested exclusively via the HTTP path:
 *   Gateway → POST /api/ingest/batch → DB + SSE
 *
 * The gateway still publishes MQTT for Home Assistant dashboards,
 * but the backend no longer subscribes or writes to the DB from MQTT.
 */

const startMqttIngestion = (_mqttClient) => {
    console.log('[MQTT Ingestion] Disabled — using HTTP-only ingestion path.');
};

module.exports = { startMqttIngestion };

/**
 * batchEmitter.js
 *
 * A singleton EventEmitter that bridges the MQTT ingestion service
 * (which writes to MongoDB) to the SSE route (which pushes to clients).
 *
 * Usage:
 *   // In mqttIngestion.js – after saving to DB:
 *   batchEmitter.emit('new_batch', batchDocument);
 *
 *   // In the SSE route – listen for events:
 *   batchEmitter.on('new_batch', handler);
 */
const { EventEmitter } = require('events');

const batchEmitter = new EventEmitter();
batchEmitter.setMaxListeners(100); // allow many concurrent SSE clients

module.exports = batchEmitter;

// Structured JSON logger. Every line is one JSON object, so logs can be searched
// by fields such as requestId, tenantId or eventId.
const pino = require('pino');
const config = require('../config');

module.exports = pino({
  level: config.logLevel,
  base: { service: process.env.SERVICE_NAME || 'api' },
  timestamp: pino.stdTimeFunctions.isoTime,
});

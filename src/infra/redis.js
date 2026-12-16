// Redis client set up so that a dead Redis can never block the API:
//  - disableOfflineQueue: commands fail at once instead of waiting in a queue
//  - short connect timeout and capped reconnect delay
//  - every call is also wrapped in a timeout (see safe())
const { createClient } = require('redis');
const config = require('../config');
const logger = require('../utils/logger');
const withTimeout = require('../utils/withTimeout');

const client = createClient({
  url: config.redisUrl,
  disableOfflineQueue: true,
  socket: {
    connectTimeout: 2000,
    reconnectStrategy: (retries) => Math.min(retries * 200, 3000),
  },
});

let lastErrorLog = 0;
client.on('error', (err) => {
  // Without this listener node-redis would crash the process. Log at most every 10s.
  if (Date.now() - lastErrorLog > 10000) {
    logger.warn({ err: err.message }, 'Redis error (cache bypassed until it is back)');
    lastErrorLog = Date.now();
  }
});
client.on('ready', () => logger.info('Redis connected'));

function connectRedis() {
  // Not awaited on purpose: the API must start even if Redis is down.
  client.connect().catch((err) => logger.warn({ err: err.message }, 'Redis connect failed'));
}

// Runs a Redis call only if Redis is ready, and never longer than 500 ms.
async function safe(fn, label = 'redis') {
  if (!client.isReady) throw new Error('Redis not ready');
  return withTimeout(fn(client), 500, label);
}

async function pingRedis() {
  return safe((c) => c.ping(), 'redis ping');
}

module.exports = { client, connectRedis, safe, pingRedis };

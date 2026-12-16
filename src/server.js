// Entry point of the API process: HTTP + Socket.IO on one port.
const http = require('node:http');
const mongoose = require('mongoose');
const config = require('./config');
const logger = require('./utils/logger');
const app = require('./app');
const { connectMongo } = require('./infra/mongo');
const { client: redis, connectRedis } = require('./infra/redis');
const { connectProducer, producer } = require('./services/eventService');
const { initSockets } = require('./sockets');
const { setIo } = require('./sockets/realtime');

async function main() {
  await connectMongo(); // MongoDB is required; Redis and Kafka are optional
  connectRedis();
  connectProducer();

  const server = http.createServer(app);
  setIo(initSockets(server));
  server.listen(config.port, () => logger.info({ port: config.port }, 'DeskFlow API listening'));

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Shutting down');
    server.close();
    await Promise.allSettled([producer.disconnect(), redis.quit(), mongoose.disconnect()]);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'API failed to start');
  process.exit(1);
});

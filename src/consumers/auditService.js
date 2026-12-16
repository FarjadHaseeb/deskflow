// audit-service: separate process, consumer group "audit-service".
// Stores every event in the auditLogs collection. Its own consumer group means
// it receives ALL events independently of notification-service.
process.env.SERVICE_NAME = 'audit-service';
const mongoose = require('mongoose');
const config = require('../config');
const logger = require('../utils/logger');
const { connectMongo } = require('../infra/mongo');
const { createKafka } = require('../infra/kafka');
const { withTenant } = require('../context/tenantContext');
const AuditLog = require('../models/AuditLog');

const consumer = createKafka('audit-service').consumer({ groupId: 'audit-service' });

// Upsert on eventId with $setOnInsert: a redelivered event changes nothing,
// so the audit trail never has duplicates.
async function storeEvent(event) {
  return withTenant(event.tenantId, async () => {
    try {
      const res = await AuditLog.updateOne(
        { eventId: event.eventId },
        { $setOnInsert: { type: event.type, ticketId: event.ticketId, occurredAt: event.occurredAt, payload: event.payload } },
        { upsert: true },
      );
      return res.upsertedCount === 1;
    } catch (err) {
      if (err.code === 11000) return false; // two deliveries raced; one won
      throw err;
    }
  });
}

async function main() {
  await connectMongo();
  await consumer.connect();
  await consumer.subscribe({ topic: config.topics.events, fromBeginning: true });
  logger.info('audit-service started');

  await consumer.run({
    eachMessage: async ({ message, partition }) => {
      let event;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        logger.error({ partition, offset: message.offset }, 'Invalid JSON message skipped');
        return;
      }
      const stored = await storeEvent(event);
      logger.info({ eventId: event.eventId, type: event.type, tenantId: event.tenantId, partition },
        stored ? 'Audit log stored' : 'Duplicate event ignored (already audited)');
    },
  });
}

async function shutdown() {
  await Promise.allSettled([consumer.disconnect(), mongoose.disconnect()]);
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  logger.fatal({ err }, 'audit-service crashed');
  process.exit(1);
});

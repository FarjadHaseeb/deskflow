// notification-service: separate process, consumer group "notification-service".
// "Sends" an email (a log line) to the ticket's customer for every event.
//  - Idempotent: a unique index on eventId means one email per event, even if
//    Kafka delivers the same message twice.
//  - On failure: 3 retries with exponential back-off, then ticket.events.dlq.
process.env.SERVICE_NAME = 'notification-service';
const { Partitioners } = require('kafkajs');
const mongoose = require('mongoose');
const config = require('../config');
const logger = require('../utils/logger');
const { connectMongo } = require('../infra/mongo');
const { createKafka } = require('../infra/kafka');
const { withTenant } = require('../context/tenantContext');
const Notification = require('../models/Notification');
const User = require('../models/User');

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 500; // 500 ms, 1 s, 2 s

const kafka = createKafka('notification-service');
const consumer = kafka.consumer({ groupId: 'notification-service' });
const dlqProducer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function subjectFor(event) {
  const p = event.payload || {};
  if (event.type === 'ticket.created') return `Ticket #${p.number} received: ${p.title}`;
  if (event.type === 'ticket.status_changed') return `Ticket #${p.number} is now ${p.to}`;
  if (event.type === 'comment.added') return `New reply on ticket #${p.number} from ${p.authorName}`;
  return `Update on ticket ${event.ticketId}`;
}

// The "email provider". FAIL_NOTIFY=true makes it fail so the DLQ path can be shown.
async function sendEmail(to, subject) {
  if (config.failNotify) throw new Error('Forced failure (FAIL_NOTIFY=true)');
  return { to, subject };
}

async function moveToDlq(event, error, log) {
  await dlqProducer.send({
    topic: config.topics.dlq,
    messages: [{
      key: event.ticketId,
      value: JSON.stringify({ ...event, failure: { error, attempts: MAX_RETRIES + 1, failedAt: new Date().toISOString(), service: 'notification-service' } }),
    }],
  });
  log.error({ error }, 'Notification failed after all retries, event moved to ticket.events.dlq');
}

async function handleEvent(event, log) {
  await withTenant(event.tenantId, async () => {
    // 1. Claim the eventId. The unique index lets only the first delivery through.
    try {
      await Notification.create({ eventId: event.eventId, type: event.type, ticketId: event.ticketId });
    } catch (err) {
      if (err.code === 11000) {
        log.info('Duplicate event ignored, notification already handled');
        return;
      }
      throw err;
    }

    const customer = await User.findById(event.payload?.customerId);
    const to = customer ? customer.email : 'unknown-recipient';
    const subject = subjectFor(event);

    // 2. Try once + 3 retries with back-off.
    let lastError;
    for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt += 1) {
      try {
        await sendEmail(to, subject);
        await Notification.updateOne({ eventId: event.eventId }, { status: 'sent', to, attempts: attempt });
        log.info({ to, subject, attempt }, `EMAIL SENT to ${to}: "${subject}"`);
        return;
      } catch (err) {
        lastError = err.message;
        log.warn({ attempt, err: err.message }, 'Notification attempt failed');
        if (attempt <= MAX_RETRIES) await sleep(BASE_DELAY_MS * 2 ** (attempt - 1));
      }
    }

    // 3. Give up: record it and park the event in the dead-letter topic.
    await Notification.updateOne({ eventId: event.eventId }, { status: 'failed', to, attempts: MAX_RETRIES + 1, error: lastError });
    await moveToDlq(event, lastError, log);
  });
}

async function main() {
  await connectMongo();
  await dlqProducer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: config.topics.events, fromBeginning: true });
  logger.info({ failNotify: config.failNotify }, 'notification-service started');

  await consumer.run({
    eachMessage: async ({ message, partition }) => {
      const correlationId = message.headers?.['x-correlation-id']?.toString();
      let event;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        logger.error({ partition, offset: message.offset }, 'Invalid JSON message skipped');
        return;
      }
      const log = logger.child({ eventId: event.eventId, type: event.type, ticketId: event.ticketId, partition, correlationId });
      await handleEvent(event, log);
    },
  });
}

async function shutdown() {
  await Promise.allSettled([consumer.disconnect(), dlqProducer.disconnect(), mongoose.disconnect()]);
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  logger.fatal({ err }, 'notification-service crashed');
  process.exit(1); // Docker restarts it
});

// Publishes domain events to Kafka (topic ticket.events).
// Fire-and-forget: the HTTP request does not wait for Kafka, so the API keeps
// answering quickly even when the broker is down. The event is logged instead.
const { randomUUID } = require('node:crypto');
const { Partitioners } = require('kafkajs');
const config = require('../config');
const logger = require('../utils/logger');
const withTimeout = require('../utils/withTimeout');
const { createKafka } = require('../infra/kafka');
const { getContext } = require('../context/tenantContext');

const kafka = createKafka('deskflow-api');
const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
let connected = false;

async function connectProducer() {
  try {
    await producer.connect();
    connected = true;
    logger.info('Kafka producer connected');
  } catch (err) {
    logger.warn({ err: err.message }, 'Kafka producer connect failed, retrying in 5s');
    setTimeout(connectProducer, 5000).unref();
  }
}

function buildEvent(type, ticket, payload) {
  return {
    eventId: randomUUID(),
    type, // ticket.created | ticket.status_changed | comment.added
    tenantId: String(ticket.tenantId),
    ticketId: String(ticket._id),
    occurredAt: new Date().toISOString(),
    payload,
  };
}

function publish(type, ticket, payload) {
  const event = buildEvent(type, ticket, payload);
  if (!connected) {
    logger.warn({ eventId: event.eventId, type }, 'Kafka unavailable, event not published');
    return event;
  }
  const message = {
    key: event.ticketId, // same ticket -> same partition -> events stay in order
    value: JSON.stringify(event),
    headers: { 'x-correlation-id': getContext().requestId || '' },
  };
  withTimeout(producer.send({ topic: config.topics.events, messages: [message] }), 5000, 'kafka send')
    .then(() => logger.info({ eventId: event.eventId, type, ticketId: event.ticketId }, 'Event published'))
    .catch((err) => logger.warn({ err: err.message, eventId: event.eventId }, 'Event publish failed'));
  return event;
}

module.exports = { connectProducer, publish, producer };

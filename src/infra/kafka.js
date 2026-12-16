// Shared kafkajs client. Short timeouts and few retries so that a dead broker
// shows up quickly instead of blocking anything for minutes.
const { Kafka, logLevel } = require('kafkajs');
const config = require('../config');

function createKafka(clientId) {
  return new Kafka({
    clientId,
    brokers: config.kafkaBrokers,
    connectionTimeout: 3000,
    requestTimeout: 5000,
    retry: { initialRetryTime: 300, retries: 3 },
    logLevel: logLevel.ERROR,
  });
}

module.exports = { createKafka };

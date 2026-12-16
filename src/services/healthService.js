// Readiness rules: MongoDB is required (down -> 503 "down").
// Redis and Kafka are optional for serving requests (down -> 200 "degraded").
const mongoose = require('mongoose');
const withTimeout = require('../utils/withTimeout');
const { pingRedis } = require('../infra/redis');
const { createKafka } = require('../infra/kafka');

const kafkaAdmin = createKafka('deskflow-health').admin();
let kafkaAdminConnected = false;

async function pingMongo() {
  if (mongoose.connection.readyState !== 1) throw new Error('not connected');
  await withTimeout(mongoose.connection.db.admin().ping(), 1000, 'mongo ping');
}

async function pingKafka() {
  try {
    if (!kafkaAdminConnected) {
      await withTimeout(kafkaAdmin.connect(), 2000, 'kafka connect');
      kafkaAdminConnected = true;
    }
    await withTimeout(kafkaAdmin.describeCluster(), 2000, 'kafka describe');
  } catch (err) {
    kafkaAdminConnected = false;
    kafkaAdmin.disconnect().catch(() => {});
    throw err;
  }
}

async function check(fn) {
  try {
    await fn();
    return { status: 'up' };
  } catch (err) {
    return { status: 'down', error: err.message };
  }
}

async function readiness() {
  const [mongo, redis, kafka] = await Promise.all([check(pingMongo), check(pingRedis), check(pingKafka)]);
  let status = 'ok';
  if (redis.status === 'down' || kafka.status === 'down') status = 'degraded';
  if (mongo.status === 'down') status = 'down';
  return { status, checks: { mongo, redis, kafka }, timestamp: new Date().toISOString() };
}

module.exports = { readiness };

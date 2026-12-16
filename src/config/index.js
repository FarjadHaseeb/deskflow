// All settings come from environment variables (see .env.example) so the same
// image runs locally and in Docker without code changes.
const env = process.env;

module.exports = {
  port: Number(env.PORT || 3000),
  logLevel: env.LOG_LEVEL || 'info',
  mongoUrl: env.MONGO_URL || 'mongodb://localhost:27018/deskflow',
  redisUrl: env.REDIS_URL || 'redis://localhost:6379',
  kafkaBrokers: (env.KAFKA_BROKERS || 'localhost:9094').split(','),
  jwtAccessSecret: env.JWT_ACCESS_SECRET || 'dev-only-secret',
  accessTokenTtl: env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenDays: Number(env.REFRESH_TOKEN_DAYS || 7),
  cacheTtlSeconds: Number(env.CACHE_TTL_SECONDS || 60),
  failNotify: env.FAIL_NOTIFY === 'true',
  topics: {
    events: 'ticket.events',
    dlq: 'ticket.events.dlq',
  },
};

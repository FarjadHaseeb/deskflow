// Gives every request a correlation id (taken from X-Request-Id if the client
// sent a sane one) and writes one structured log line when the response is done.
const { randomUUID } = require('node:crypto');
const logger = require('../utils/logger');

function requestLogger(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
  res.set('X-Request-Id', req.id);
  req.log = logger.child({ requestId: req.id });

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    req.log.info({
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      durationMs: Math.round(Number(process.hrtime.bigint() - start) / 1e6),
      tenantId: req.user?.tenantId,
      userId: req.user?.id,
    }, 'request completed');
  });
  next();
}

module.exports = requestLogger;

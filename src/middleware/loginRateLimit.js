// Max 5 login attempts per minute for the same IP + email (fixed window in Redis).
// The 6th attempt gets 429 with Retry-After = seconds left in the window.
// If Redis is down we "fail open" (allow the login) so users are not locked out.
const AppError = require('../utils/AppError');
const { safe } = require('../infra/redis');

const LIMIT = 5;
const WINDOW_SECONDS = 60;

async function loginRateLimit(req, res, next) {
  const email = String(req.body?.email || '').toLowerCase();
  const key = `rl:login:${req.ip}:${email}`;

  let count;
  let ttl;
  try {
    // INCR counts the attempt; EXPIRE ... NX starts the 60s window only on the first one.
    [count, , ttl] = await safe(
      (c) => c.multi().incr(key).expire(key, WINDOW_SECONDS, 'NX').ttl(key).exec(),
      'rate limit',
    );
  } catch (err) {
    req.log.warn({ err: err.message }, 'Rate limiter unavailable, allowing login');
    return next();
  }

  res.set('X-RateLimit-Limit', String(LIMIT));
  res.set('X-RateLimit-Remaining', String(Math.max(LIMIT - count, 0)));
  if (count > LIMIT) {
    const retryAfter = ttl > 0 ? ttl : WINDOW_SECONDS;
    res.set('Retry-After', String(retryAfter));
    throw new AppError(429, 'TOO_MANY_REQUESTS', `Too many login attempts. Try again in ${retryAfter} seconds.`);
  }
  next();
}

module.exports = loginRateLimit;

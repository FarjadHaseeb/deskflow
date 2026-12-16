// Read-through cache for GET /tickets and GET /stats.
// Every function swallows Redis errors: if Redis is down the API simply reads
// from MongoDB (X-Cache: BYPASS) instead of failing or hanging.
const config = require('../config');
const logger = require('../utils/logger');
const { safe } = require('../infra/redis');

// Key = tenant + who is asking + the (sorted) query string.
// Customers get their own key because they only see their own tickets.
function ticketsKey(user, query) {
  const scope = user.role === 'customer' ? `user:${user.id}` : 'staff';
  const qs = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)),
  ).toString();
  return `cache:tickets:${user.tenantId}:${scope}:${qs}`;
}

function statsKey(tenantId) {
  return `cache:stats:${tenantId}`;
}

async function get(key) {
  try {
    const value = await safe((c) => c.get(key), 'cache get');
    return value ? { status: 'HIT', data: JSON.parse(value) } : { status: 'MISS' };
  } catch {
    return { status: 'BYPASS' };
  }
}

async function set(key, data) {
  try {
    await safe((c) => c.set(key, JSON.stringify(data), { EX: config.cacheTtlSeconds }), 'cache set');
  } catch {
    // cache is optional
  }
}

// Called after every write: drop all ticket lists and the stats of this tenant.
async function invalidateTenant(tenantId) {
  try {
    const keys = [statsKey(tenantId)];
    let cursor = '0';
    do {
      const res = await safe((c) => c.scan(cursor, { MATCH: `cache:tickets:${tenantId}:*`, COUNT: 100 }), 'cache scan');
      cursor = String(res.cursor);
      keys.push(...res.keys);
    } while (cursor !== '0');
    await safe((c) => c.del(keys), 'cache del');
  } catch (err) {
    logger.warn({ err: err.message, tenantId }, 'Cache invalidation skipped (Redis unavailable)');
  }
}

module.exports = { ticketsKey, statsKey, get, set, invalidateTenant };

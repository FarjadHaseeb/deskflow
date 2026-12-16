// Request-scoped context using AsyncLocalStorage.
// The auth middleware stores the tenantId from the verified JWT here; the tenant
// plugin reads it inside every Mongoose query. Because the value follows the async
// call chain, services never have to pass tenantId around by hand.
const { AsyncLocalStorage } = require('node:async_hooks');

const storage = new AsyncLocalStorage();

// Run fn with the given context, e.g. { tenantId, userId, role, requestId }.
function runWithContext(context, fn) {
  return storage.run(context, fn);
}

// A Mongoose query is lazy: it only runs when awaited. If fn returns a query we
// call exec() here, while we are still inside the context.
function runNow(context, fn) {
  return storage.run(context, () => {
    const result = fn();
    return result && typeof result.exec === 'function' ? result.exec() : result;
  });
}

// Shortcut for code that is not an HTTP request (seed, consumers, sockets, login).
function withTenant(tenantId, fn) {
  return runNow({ tenantId: String(tenantId) }, fn);
}

// Explicit escape hatch: queries that must look across tenants on purpose
// (e.g. finding a refresh token by its hash). Every use is easy to find with grep.
function runAsSystem(fn) {
  return runNow({ system: true }, fn);
}

function getContext() {
  return storage.getStore() || {};
}

module.exports = { runWithContext, withTenant, runAsSystem, getContext };

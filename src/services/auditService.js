const AuditLog = require('../models/AuditLog');

// Tenant-scoped by the plugin; admin-only is enforced on the route.
async function listAudit({ type, ticketId, page, limit }) {
  const filter = {};
  if (type) filter.type = type;
  if (ticketId) filter.ticketId = ticketId;
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ occurredAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { items, page, limit, total, pages: Math.ceil(total / limit) };
}

module.exports = { listAudit };

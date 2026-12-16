// Written by audit-service, read by GET /api/v1/audit.
const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const auditLogSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true }, // unique = no duplicates on redelivery
    type: { type: String, required: true },
    ticketId: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    payload: { type: Object, default: {} },
  },
  { timestamps: true, collection: 'auditLogs' },
);

auditLogSchema.plugin(tenantPlugin);
auditLogSchema.index({ tenantId: 1, occurredAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);

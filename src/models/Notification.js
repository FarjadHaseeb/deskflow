// One row per event the notification-service has handled.
// The unique index on eventId is what makes the consumer idempotent: the second
// insert of the same eventId fails, so the email is never sent twice.
const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const notificationSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    ticketId: { type: String, required: true },
    to: { type: String, default: null },
    status: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: null },
  },
  { timestamps: true },
);

notificationSchema.plugin(tenantPlugin);

module.exports = mongoose.model('Notification', notificationSchema);

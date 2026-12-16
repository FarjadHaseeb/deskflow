const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const PRIORITIES = ['low', 'medium', 'high'];

// The only allowed moves. Anything else (skipping, going back, same status) is a 409.
const NEXT_STATUS = {
  open: 'in_progress',
  in_progress: 'resolved',
  resolved: 'closed',
  closed: null,
};

const ticketSchema = new mongoose.Schema(
  {
    number: { type: Number, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    status: { type: String, enum: STATUSES, default: 'open' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // the customer
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

ticketSchema.plugin(tenantPlugin);
// Ticket #1 exists once per tenant, not once globally.
ticketSchema.index({ tenantId: 1, number: 1 }, { unique: true });
// Supports the list filters.
ticketSchema.index({ tenantId: 1, status: 1, priority: 1, assignee: 1, createdAt: -1 });

module.exports = mongoose.model('Ticket', ticketSchema);
module.exports.STATUSES = STATUSES;
module.exports.PRIORITIES = PRIORITIES;
module.exports.NEXT_STATUS = NEXT_STATUS;

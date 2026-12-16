// Ticket business rules. Tenant filtering is NOT done here (the plugin does it);
// this file only adds the customer ownership rule and the status workflow.
const AppError = require('../utils/AppError');
const Ticket = require('../models/Ticket');
const Comment = require('../models/Comment');
const Counter = require('../models/Counter');
const User = require('../models/User');
const cache = require('./cacheService');
const events = require('./eventService');
const { emitTicketEvent } = require('../sockets/realtime');

const { NEXT_STATUS, STATUSES } = Ticket;

// Customers only ever see their own tickets. For anything else the ticket
// simply "does not exist" for them (404), same as a ticket of another tenant.
function ownershipFilter(user) {
  return user.role === 'customer' ? { createdBy: user.id } : {};
}

async function findTicketOr404(id, user) {
  const ticket = await Ticket.findOne({ _id: id, ...ownershipFilter(user) });
  if (!ticket) throw AppError.notFound('Ticket');
  return ticket;
}

// Side effects of every successful write, in one place:
// clear cache -> push to sockets -> publish Kafka event (fire-and-forget).
async function afterWrite({ ticket, socketEvent, socketData, eventType, eventPayload }) {
  await cache.invalidateTenant(ticket.tenantId);
  emitTicketEvent(socketEvent, ticket, socketData);
  if (eventType) events.publish(eventType, ticket, eventPayload);
}

async function listTickets(user, query) {
  const key = cache.ticketsKey(user, query);
  const cached = await cache.get(key);
  if (cached.status === 'HIT') return { cacheStatus: 'HIT', body: cached.data };

  const { status, priority, assignee, page, limit } = query;
  const filter = { ...ownershipFilter(user) };
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (assignee) filter.assignee = assignee;

  const [items, total] = await Promise.all([
    Ticket.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Ticket.countDocuments(filter),
  ]);
  const body = { items, page, limit, total, pages: Math.ceil(total / limit) };

  if (cached.status === 'MISS') await cache.set(key, body);
  return { cacheStatus: cached.status, body };
}

async function createTicket(user, { title, description, priority }) {
  const number = await Counter.next('ticket'); // atomic per-tenant sequence
  const ticket = await Ticket.create({ number, title, description, priority, createdBy: user.id });

  await afterWrite({
    ticket,
    socketEvent: 'ticket:created',
    socketData: ticket.toJSON(),
    eventType: 'ticket.created',
    eventPayload: { number, title, priority: ticket.priority, status: ticket.status, customerId: String(ticket.createdBy) },
  });
  return ticket;
}

async function updateTicket(user, id, data) {
  const ticket = await findTicketOr404(id, user);

  if (user.role === 'customer' && (data.priority !== undefined || data.assignee !== undefined)) {
    throw AppError.forbidden('Customers may only change the title and description');
  }
  if (data.assignee) {
    // Looked up inside the tenant, so an agent id from another tenant is "not found".
    const agent = await User.findOne({ _id: data.assignee, role: { $in: ['agent', 'admin'] } });
    if (!agent) throw new AppError(400, 'INVALID_ASSIGNEE', 'Assignee must be an agent or admin of this tenant');
  }

  Object.assign(ticket, data);
  await ticket.save();
  await afterWrite({ ticket, socketEvent: 'ticket:updated', socketData: ticket.toJSON() });
  return ticket;
}

async function changeStatus(user, id, newStatus) {
  const ticket = await findTicketOr404(id, user);
  const from = ticket.status;

  if (NEXT_STATUS[from] !== newStatus) {
    const allowed = NEXT_STATUS[from] || 'none (ticket is closed)';
    throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot change status from ${from} to ${newStatus}`, [
      { field: 'body.status', message: `Allowed next status from ${from}: ${allowed}. Workflow: ${STATUSES.join(' -> ')}` },
    ]);
  }

  // Conditional update: succeeds only if nobody changed the status in between.
  const updated = await Ticket.findOneAndUpdate(
    { _id: id, status: from },
    { status: newStatus },
    { returnDocument: 'after' },
  );
  if (!updated) throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Ticket status was changed by someone else, reload and retry');

  await afterWrite({
    ticket: updated,
    socketEvent: 'ticket:updated',
    socketData: updated.toJSON(),
    eventType: 'ticket.status_changed',
    eventPayload: {
      number: updated.number, title: updated.title, from, to: newStatus,
      customerId: String(updated.createdBy), changedBy: user.id,
    },
  });
  return updated;
}

async function deleteTicket(user, id) {
  const ticket = await Ticket.findOneAndDelete({ _id: id });
  if (!ticket) throw AppError.notFound('Ticket');
  await Comment.deleteMany({ ticketId: id });
  await afterWrite({ ticket, socketEvent: 'ticket:deleted', socketData: { _id: String(ticket._id) } });
}

async function getStats() {
  // The tenant plugin adds the { tenantId } $match to this pipeline.
  const rows = await Ticket.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  rows.forEach((r) => { byStatus[r._id] = r.count; });
  return { byStatus, total: rows.reduce((sum, r) => sum + r.count, 0) };
}

async function getStatsCached(user) {
  const key = cache.statsKey(user.tenantId);
  const cached = await cache.get(key);
  if (cached.status === 'HIT') return { cacheStatus: 'HIT', body: cached.data };
  const body = await getStats();
  if (cached.status === 'MISS') await cache.set(key, body);
  return { cacheStatus: cached.status, body };
}

module.exports = {
  ownershipFilter, findTicketOr404, afterWrite,
  listTickets, createTicket, updateTicket, changeStatus, deleteTicket, getStatsCached,
};

// Socket.IO server: JWT handshake, rooms, typing, presence and resync.
const { Server } = require('socket.io');
const logger = require('../utils/logger');
const Ticket = require('../models/Ticket');
const Comment = require('../models/Comment');
const { verifyAccessToken } = require('../utils/tokens');
const { withTenant } = require('../context/tenantContext');
const { ownershipFilter } = require('../services/ticketService');
const { rooms } = require('./realtime');

const agentsRoom = (tenantId) => `agents:${tenantId}`;
const isObjectId = (v) => /^[a-f\d]{24}$/i.test(String(v));

// Online agents of a tenant = distinct users in the agents room (works across tabs).
async function onlineAgents(io, tenantId) {
  const sockets = await io.in(agentsRoom(tenantId)).fetchSockets();
  const byId = new Map(sockets.map((s) => [s.data.user.id, { id: s.data.user.id, name: s.data.user.name }]));
  return [...byId.values()];
}

async function broadcastPresence(io, tenantId) {
  io.to(rooms.tenant(tenantId)).emit('presence:agents', { agents: await onlineAgents(io, tenantId) });
}

// Ownership check BEFORE joining ticket:<id>. Returns the ticket snapshot.
async function openTicket(socket, ticketId) {
  const user = socket.data.user;
  if (!isObjectId(ticketId)) return { ok: false, error: 'INVALID_ID' };
  return withTenant(user.tenantId, async () => {
    const ticket = await Ticket.findOne({ _id: ticketId, ...ownershipFilter(user) }).lean();
    if (!ticket) return { ok: false, error: 'NOT_FOUND' };
    socket.join(rooms.ticket(ticketId));
    const comments = await Comment.find({ ticketId }).sort({ createdAt: 1 }).lean();
    return { ok: true, ticket, comments };
  });
}

// Wraps a handler so errors become { ok:false } acks instead of crashing.
function handler(fn) {
  return async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      reply(await fn(payload || {}));
    } catch (err) {
      logger.error({ err: err.message }, 'Socket handler failed');
      reply({ ok: false, error: 'SERVER_ERROR' });
    }
  };
}

function initSockets(httpServer) {
  const io = new Server(httpServer, { cors: { origin: '*' } });

  // 1. Handshake authentication: no valid JWT, no connection.
  io.use((socket, next) => {
    try {
      const claims = verifyAccessToken(socket.handshake.auth?.token);
      socket.data.user = { id: claims.sub, tenantId: claims.tenantId, role: claims.role, name: claims.name };
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    // 2. Fixed rooms, decided by the server from the token (never by the client).
    socket.join(rooms.tenant(user.tenantId));
    socket.join(rooms.user(user.id));
    if (user.role !== 'customer') socket.join(rooms.staff(user.tenantId));
    if (user.role === 'agent') socket.join(agentsRoom(user.tenantId));
    logger.info({ userId: user.id, tenantId: user.tenantId, role: user.role, socketId: socket.id }, 'Socket connected');
    broadcastPresence(io, user.tenantId);

    // 3. Open / close a ticket view.
    socket.on('ticket:join', handler(({ ticketId }) => openTicket(socket, ticketId)));
    socket.on('ticket:leave', handler(async ({ ticketId }) => {
      socket.leave(rooms.ticket(ticketId));
      return { ok: true };
    }));

    // 4. Typing indicator: only relayed inside a ticket room the sender has joined.
    socket.on('ticket:typing', ({ ticketId, isTyping } = {}) => {
      const room = rooms.ticket(ticketId);
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit('ticket:typing', { ticketId, userId: user.id, name: user.name, isTyping: Boolean(isTyping) });
    });

    // 5. Resync after reconnect: client sends the tickets it had open; server
    //    re-joins them (with ownership checks) and answers with a fresh snapshot.
    socket.on('sync', handler(async ({ openTicketIds = [] }) => {
      const openTickets = [];
      for (const ticketId of openTicketIds.slice(0, 20)) {
        const result = await openTicket(socket, ticketId);
        if (result.ok) openTickets.push(result);
      }
      const tickets = await withTenant(user.tenantId, () => Ticket.find(ownershipFilter(user)).sort({ createdAt: -1 }).limit(20).lean());
      return { ok: true, user, tickets, openTickets, onlineAgents: await onlineAgents(io, user.tenantId), serverTime: new Date().toISOString() };
    }));

    socket.on('disconnect', (reason) => {
      logger.info({ userId: user.id, socketId: socket.id, reason }, 'Socket disconnected');
      broadcastPresence(io, user.tenantId);
    });
  });

  return io;
}

module.exports = { initSockets };

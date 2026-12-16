// Small bridge so services can emit socket events without knowing Socket.IO setup.
let io = null;

const rooms = {
  tenant: (tenantId) => `tenant:${tenantId}`, // everybody of a company (presence)
  staff: (tenantId) => `staff:${tenantId}`, // admins + agents of a company
  user: (userId) => `user:${userId}`, // one user (all their tabs/devices)
  ticket: (ticketId) => `ticket:${ticketId}`, // sockets that opened this ticket
};

function setIo(server) {
  io = server;
}

function getIo() {
  return io;
}

// Ticket events go to: staff of the same tenant, the customer who owns the
// ticket, and sockets that opened the ticket. Never to the whole tenant room,
// so a customer never hears about another customer's ticket.
function emitTicketEvent(eventName, ticket, data) {
  if (!io) return;
  io.to([
    rooms.staff(ticket.tenantId),
    rooms.user(ticket.createdBy),
    rooms.ticket(ticket._id),
  ]).emit(eventName, data);
}

module.exports = { rooms, setIo, getIo, emitTicketEvent };

const AppError = require('../utils/AppError');
const Comment = require('../models/Comment');
const { findTicketOr404, afterWrite } = require('./ticketService');

async function listComments(user, ticketId) {
  await findTicketOr404(ticketId, user); // same tenant + ownership rules as the ticket
  return Comment.find({ ticketId }).sort({ createdAt: 1 });
}

async function addComment(user, ticketId, body) {
  const ticket = await findTicketOr404(ticketId, user);
  if (ticket.status === 'closed') throw AppError.conflict('Ticket is closed; comments are not allowed');

  const comment = await Comment.create({ ticketId, authorId: user.id, body });
  await afterWrite({
    ticket,
    socketEvent: 'comment:added',
    socketData: { ticketId: String(ticket._id), comment: { ...comment.toJSON(), authorName: user.name } },
    eventType: 'comment.added',
    eventPayload: {
      commentId: String(comment._id), number: ticket.number, title: ticket.title,
      authorId: user.id, authorName: user.name, body: body.slice(0, 200), customerId: String(ticket.createdBy),
    },
  });
  return comment;
}

module.exports = { listComments, addComment };

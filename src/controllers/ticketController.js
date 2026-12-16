const ticketService = require('../services/ticketService');
const commentService = require('../services/commentService');

async function list(req, res) {
  const { cacheStatus, body } = await ticketService.listTickets(req.user, req.valid.query);
  res.set('X-Cache', cacheStatus);
  res.json(body);
}

async function get(req, res) {
  res.json(await ticketService.findTicketOr404(req.valid.params.id, req.user));
}

async function create(req, res) {
  res.status(201).json(await ticketService.createTicket(req.user, req.valid.body));
}

async function update(req, res) {
  res.json(await ticketService.updateTicket(req.user, req.valid.params.id, req.valid.body));
}

async function changeStatus(req, res) {
  res.json(await ticketService.changeStatus(req.user, req.valid.params.id, req.valid.body.status));
}

async function remove(req, res) {
  await ticketService.deleteTicket(req.user, req.valid.params.id);
  res.status(204).end();
}

async function listComments(req, res) {
  res.json(await commentService.listComments(req.user, req.valid.params.id));
}

async function addComment(req, res) {
  res.status(201).json(await commentService.addComment(req.user, req.valid.params.id, req.valid.body.body));
}

async function stats(req, res) {
  const { cacheStatus, body } = await ticketService.getStatsCached(req.user);
  res.set('X-Cache', cacheStatus);
  res.json(body);
}

module.exports = { list, get, create, update, changeStatus, remove, listComments, addComment, stats };

const userService = require('../services/userService');

async function list(req, res) {
  res.json(await userService.listUsers(req.valid.query));
}

async function get(req, res) {
  res.json(await userService.getUser(req.valid.params.id));
}

async function create(req, res) {
  res.status(201).json(await userService.createUser(req.valid.body));
}

async function update(req, res) {
  res.json(await userService.updateUser(req.valid.params.id, req.valid.body));
}

async function remove(req, res) {
  await userService.deleteUser(req.valid.params.id, req.user.id);
  res.status(204).end();
}

module.exports = { list, get, create, update, remove };

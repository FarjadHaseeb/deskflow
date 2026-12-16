// Controllers only translate HTTP <-> service calls. No business rules here.
const authService = require('../services/authService');

async function register(req, res) {
  const result = await authService.registerTenant(req.valid.body);
  res.status(201).json(result);
}

async function login(req, res) {
  res.json(await authService.login(req.valid.body));
}

async function refresh(req, res) {
  res.json(await authService.refresh(req.valid.body.refreshToken));
}

async function logout(req, res) {
  await authService.logout(req.user.id, req.valid.body.refreshToken);
  res.status(204).end();
}

function me(req, res) {
  res.json({ user: req.user });
}

module.exports = { register, login, refresh, logout, me };

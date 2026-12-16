const tenantService = require('../services/tenantService');

async function getMine(req, res) {
  res.json(await tenantService.getTenant(req.user.tenantId));
}

async function updateMine(req, res) {
  res.json(await tenantService.updateTenant(req.user.tenantId, req.valid.body));
}

module.exports = { getMine, updateMine };

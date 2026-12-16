const auditService = require('../services/auditService');

async function list(req, res) {
  res.json(await auditService.listAudit(req.valid.query));
}

module.exports = { list };

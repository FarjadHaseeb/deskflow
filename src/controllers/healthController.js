const healthService = require('../services/healthService');

// Liveness: the process is running. No dependency checks on purpose.
function live(req, res) {
  res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
}

// Readiness: can we serve traffic? "down" only when MongoDB is unreachable.
async function ready(req, res) {
  const result = await healthService.readiness();
  res.status(result.status === 'down' ? 503 : 200).json(result);
}

module.exports = { live, ready };

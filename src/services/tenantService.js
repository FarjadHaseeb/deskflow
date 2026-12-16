const AppError = require('../utils/AppError');
const Tenant = require('../models/Tenant');

// The Tenant collection has no tenantId field; we look it up by the id from the token.
async function getTenant(tenantId) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) throw AppError.notFound('Tenant');
  return tenant;
}

async function updateTenant(tenantId, data) {
  const tenant = await Tenant.findByIdAndUpdate(tenantId, data, { returnDocument: 'after' });
  if (!tenant) throw AppError.notFound('Tenant');
  return tenant;
}

module.exports = { getTenant, updateTenant };

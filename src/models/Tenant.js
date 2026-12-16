// A tenant is a company using DeskFlow. It is the root of tenancy, so it does
// NOT use the tenant plugin.
const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Tenant', tenantSchema);

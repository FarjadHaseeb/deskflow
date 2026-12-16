// THE one place where tenant isolation is enforced.
// Applied to every tenant-owned schema. It:
//   1. adds a required, indexed tenantId field,
//   2. adds { tenantId } to every query / update / delete / aggregate,
//   3. stamps tenantId on new documents,
//   4. throws if there is no tenant context (so a forgotten check fails loudly
//      instead of leaking data). Only runAsSystem() may skip the filter.
const mongoose = require('mongoose');
const { getContext } = require('../context/tenantContext');

const QUERY_HOOKS = [
  'countDocuments', 'deleteMany', 'deleteOne', 'distinct', 'find', 'findOne',
  'findOneAndDelete', 'findOneAndReplace', 'findOneAndUpdate', 'replaceOne',
  'updateMany', 'updateOne',
];

function requireTenant(modelName) {
  const ctx = getContext();
  if (ctx.system) return null; // explicit system operation, no filter
  if (!ctx.tenantId) {
    throw new Error(`Tenant context missing for ${modelName} query (refusing to run unscoped)`);
  }
  return ctx.tenantId;
}

function tenantPlugin(schema) {
  schema.add({
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
  });

  schema.pre(QUERY_HOOKS, async function () {
    const tenantId = requireTenant(this.model.modelName);
    if (tenantId) this.where({ tenantId });
  });

  schema.pre('aggregate', async function () {
    const tenantId = requireTenant(this.model().modelName);
    if (tenantId) {
      this.pipeline().unshift({ $match: { tenantId: new mongoose.Types.ObjectId(tenantId) } });
    }
  });

  // 'validate' runs before 'save', so tenantId is set before "required" is checked.
  schema.pre('validate', async function () {
    const tenantId = requireTenant(this.constructor.modelName);
    if (this.isNew && tenantId) this.tenantId = tenantId; // never trust a value from the body
  });

  schema.pre('insertMany', async function (docs) {
    const tenantId = requireTenant(this.modelName);
    if (tenantId) docs.forEach((d) => { d.tenantId = tenantId; });
  });
}

module.exports = tenantPlugin;

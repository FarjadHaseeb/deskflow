// Per-tenant sequence used for human-friendly ticket numbers (1, 2, 3 ... per company).
const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const counterSchema = new mongoose.Schema({
  name: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

counterSchema.plugin(tenantPlugin);
counterSchema.index({ tenantId: 1, name: 1 }, { unique: true });

// $inc inside findOneAndUpdate is atomic, so two requests at the same moment
// can never receive the same number.
counterSchema.statics.next = async function (name) {
  const inc = () => this.findOneAndUpdate(
    { name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  try {
    return (await inc()).seq;
  } catch (err) {
    // Two first-ever upserts at the same time: one wins, the other retries once.
    if (err.code === 11000) return (await inc()).seq;
    throw err;
  }
};

module.exports = mongoose.model('Counter', counterSchema);

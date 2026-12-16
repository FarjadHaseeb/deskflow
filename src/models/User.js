const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const ROLES = ['admin', 'agent', 'customer'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false }, // never returned by default
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true },
);

userSchema.plugin(tenantPlugin);
// Same email may exist in two different companies, but only once per company.
userSchema.index({ tenantId: 1, email: 1 }, { unique: true });

userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
module.exports.ROLES = ROLES;

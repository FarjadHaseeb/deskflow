// Refresh tokens are stored only as a SHA-256 hash. If the database leaks, the
// raw tokens cannot be used. A token is used once: refreshing revokes it.
const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');

const refreshTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    // rotated = replaced by refresh, logout = user logged out, reuse-detected = killed after theft
    revokedReason: { type: String, enum: ['rotated', 'logout', 'reuse-detected', null], default: null },
  },
  { timestamps: true },
);

refreshTokenSchema.plugin(tenantPlugin);
// MongoDB deletes expired tokens by itself.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);

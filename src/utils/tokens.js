const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');

// Short-lived access token. tenantId and role travel inside the signed token,
// which is the only place the API ever reads the tenant from.
function signAccessToken(user) {
  return jwt.sign(
    { sub: String(user._id), tenantId: String(user.tenantId), role: user.role, name: user.name },
    config.jwtAccessSecret,
    { expiresIn: config.accessTokenTtl },
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, config.jwtAccessSecret);
}

// Refresh tokens are random (not JWTs). 48 random bytes cannot be guessed, so a
// fast SHA-256 is enough to store them safely and still look them up by index.
function newRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = { signAccessToken, verifyAccessToken, newRefreshToken, hashToken };

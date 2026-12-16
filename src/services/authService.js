const bcrypt = require('bcrypt');
const config = require('../config');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const { withTenant, runAsSystem } = require('../context/tenantContext');
const { signAccessToken, newRefreshToken, hashToken } = require('../utils/tokens');

const BCRYPT_ROUNDS = 10;

function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

// Creates an access token + a new refresh token (only its hash is saved).
async function issueTokens(user) {
  const refreshToken = newRefreshToken();
  await withTenant(user.tenantId, () => RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + config.refreshTokenDays * 24 * 3600 * 1000),
  }));
  return { accessToken: signAccessToken(user), refreshToken, tokenType: 'Bearer', expiresIn: config.accessTokenTtl };
}

// Company sign-up: creates the tenant and its first admin.
async function registerTenant({ companyName, slug, adminName, email, password }) {
  if (await Tenant.exists({ slug })) throw AppError.conflict(`Tenant slug "${slug}" is already taken`);

  const tenant = await Tenant.create({ name: companyName, slug });
  const admin = await withTenant(tenant._id, async () => User.create({
    name: adminName, email, role: 'admin', passwordHash: await hashPassword(password),
  }));
  const tokens = await issueTokens(admin);
  return { tenant, user: admin, ...tokens };
}

// Login is a "system case": there is no token yet, so the tenant is found by its
// slug and the user is looked up inside that tenant only.
async function login({ tenant: slug, email, password }) {
  const invalid = new AppError(401, 'INVALID_CREDENTIALS', 'Invalid tenant, email or password');
  const tenant = await Tenant.findOne({ slug });
  if (!tenant) throw invalid;

  const user = await withTenant(tenant._id, () => User.findOne({ email }).select('+passwordHash'));
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw invalid;

  const tokens = await issueTokens(user);
  return { user, tenant: { id: tenant._id, name: tenant.name, slug: tenant.slug }, ...tokens };
}

// Rotation: the old refresh token is revoked and a new pair is issued.
// Using an already-rotated token again means it was stolen -> revoke all sessions.
async function refresh(rawToken) {
  const tokenHash = hashToken(rawToken);
  // System case: we only have the token, not the tenant. Atomic, so two parallel
  // refreshes with the same token cannot both succeed.
  const current = await runAsSystem(() => RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { revokedAt: new Date(), revokedReason: 'rotated' },
  ));

  if (!current) {
    const old = await runAsSystem(() => RefreshToken.findOne({ tokenHash }));
    if (old && old.revokedReason === 'rotated') {
      await runAsSystem(() => RefreshToken.updateMany(
        { userId: old.userId, revokedAt: null },
        { revokedAt: new Date(), revokedReason: 'reuse-detected' },
      ));
      logger.warn({ userId: String(old.userId), tenantId: String(old.tenantId) }, 'Refresh token reuse detected, all sessions revoked');
      throw new AppError(401, 'TOKEN_REUSED', 'Refresh token was already used; please log in again');
    }
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid, expired or logged out');
  }

  const user = await withTenant(current.tenantId, () => User.findById(current.userId));
  if (!user) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'User no longer exists');
  return issueTokens(user);
}

// Logout: revoke this refresh token (runs inside the caller's tenant context).
async function logout(userId, rawToken) {
  await RefreshToken.updateOne(
    { tokenHash: hashToken(rawToken), userId, revokedAt: null },
    { revokedAt: new Date(), revokedReason: 'logout' },
  );
}

module.exports = { registerTenant, login, refresh, logout, hashPassword };

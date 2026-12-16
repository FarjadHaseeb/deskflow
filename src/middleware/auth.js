const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/tokens');
const { runWithContext } = require('../context/tenantContext');

// Verifies the Bearer JWT and opens the tenant context for the rest of the
// request. tenantId comes ONLY from the verified token.
function authenticate(req, res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw AppError.unauthorized();

  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch (err) {
    const code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
    throw new AppError(401, code, 'Access token is invalid or expired');
  }

  req.user = { id: claims.sub, tenantId: claims.tenantId, role: claims.role, name: claims.name };
  // Everything after next() (controllers, services, Mongoose hooks) runs inside this context.
  runWithContext(
    { tenantId: claims.tenantId, userId: claims.sub, role: claims.role, requestId: req.id },
    next,
  );
}

// Role-based access control: authorize('admin', 'agent')
function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) throw AppError.forbidden();
    next();
  };
}

module.exports = { authenticate, authorize };

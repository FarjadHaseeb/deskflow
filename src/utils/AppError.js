// An error that already knows its HTTP status and machine-readable code.
// The error handler turns it into the one JSON error format.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

AppError.badRequest = (msg, details) => new AppError(400, 'BAD_REQUEST', msg, details);
AppError.unauthorized = (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg);
AppError.forbidden = (msg = 'You do not have permission for this action') => new AppError(403, 'FORBIDDEN', msg);
AppError.notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
AppError.conflict = (msg, details) => new AppError(409, 'CONFLICT', msg, details);

module.exports = AppError;

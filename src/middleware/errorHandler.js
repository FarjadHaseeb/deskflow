// The ONE place that writes error responses. Every error, whatever its source,
// leaves the API in the same shape:
//   { "error": { "code": "...", "message": "...", "details": [...], "requestId": "..." } }
const AppError = require('../utils/AppError');

function notFound(req, res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong';
  let details;

  if (err instanceof AppError) {
    ({ status, code, message, details } = err);
  } else if (err.type === 'entity.parse.failed') {
    status = 400; code = 'INVALID_JSON'; message = 'Request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request body is too large';
  } else if (err.code === 11000) {
    status = 409; code = 'DUPLICATE'; message = 'A record with the same unique value already exists';
    details = Object.keys(err.keyValue || {}).map((field) => ({ field, message: 'already exists' }));
  } else if (err.name === 'CastError') {
    status = 400; code = 'INVALID_ID'; message = `Invalid value for ${err.path}`;
  }

  const log = req.log || console;
  if (status >= 500) log.error({ err }, 'Unhandled error');
  else log.warn({ code, status }, message);

  res.status(status).json({ error: { code, message, ...(details && { details }), requestId: req.id } });
}

module.exports = { notFound, errorHandler };

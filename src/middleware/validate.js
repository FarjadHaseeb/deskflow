// Validates params, query and body with zod schemas. Parsed (cleaned, defaulted)
// values are put on req.valid so controllers never read raw input.
const AppError = require('../utils/AppError');

function validate(schemas) {
  return (req, res, next) => {
    req.valid = {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        const details = result.error.issues.map((issue) => ({
          field: [part, ...issue.path].join('.'),
          message: issue.message,
        }));
        throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', details);
      }
      req.valid[part] = result.data;
    }
    next();
  };
}

module.exports = validate;

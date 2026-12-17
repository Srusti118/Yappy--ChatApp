import AppError from '../utils/AppError.js'

/**
 * Express middleware that validates the request body against a Zod schema.
 */
function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body)

    if (!result.success) {
      const issues = result.error.issues || result.error.errors || []
      const details = issues.map((err) => ({
        field: Array.isArray(err.path) ? err.path.join('.') : '',
        message: err.message,
      }))
      return next(new AppError('Validation failed', 400, details))
    }

    req.body = result.data
    next()
  }
}

export default validate

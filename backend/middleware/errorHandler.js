export function notFound(req, res, next) {
  res.status(404).json({ error: 'Route not found' })
}

export function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500
  const isProd = process.env.NODE_ENV === 'production'

  if (statusCode >= 500) {
    console.error('[API Error]', err)
  }

  const message =
    isProd && statusCode >= 500
      ? 'Internal server error'
      : err.message || 'Something went wrong'

  const response = { error: message }
  if (err.details && (!isProd || statusCode < 500)) {
    response.details = err.details
  }

  res.status(statusCode).json(response)
}

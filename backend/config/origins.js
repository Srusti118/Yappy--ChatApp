const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
]

/**
 * Returns deduplicated allowed origins from FRONTEND_URL (supports comma-separated list)
 * merged with local development origins.
 */
export function getAllowedOrigins() {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  return [...new Set([...configured, ...DEFAULT_DEV_ORIGINS])]
}

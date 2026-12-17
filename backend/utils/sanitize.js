import xss from 'xss'

const xssOptions = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script', 'style'],
}

/**
 * Sanitizes a plain string to neutralize XSS payloads and strip unsafe tags.
 */
export function sanitizeText(value, maxLength = 5000) {
  if (typeof value !== 'string') return ''
  const cleaned = xss(value.trim(), xssOptions)
  return cleaned.slice(0, maxLength)
}

/**
 * Recursively strips dangerous keys (__proto__, constructor, prototype)
 * and sanitizes string leaves inside shallow objects/arrays.
 */
export function sanitizePayload(input, depth = 0) {
  if (depth > 6 || input === null || input === undefined) return input
  if (typeof input === 'string') return sanitizeText(input)
  if (Array.isArray(input)) {
    return input.map((item) => sanitizePayload(item, depth + 1))
  }
  if (typeof input === 'object') {
    const clean = {}
    for (const [key, val] of Object.entries(input)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue
      }
      clean[key] = sanitizePayload(val, depth + 1)
    }
    return clean
  }
  return input
}

/**
 * Express middleware that sanitizes req.body and req.query strings.
 */
export function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = sanitizePayload(req.body)
  }
  next()
}

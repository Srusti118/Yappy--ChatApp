/**
 * Sliding-window per-user rate limiter for Socket.IO events.
 * Prevents message flooding, typing spam, and signaling abuse.
 */
export function createSocketRateLimiter({ maxEvents = 40, windowMs = 10000 } = {}) {
  const buckets = new Map()

  return {
    consume(key) {
      const now = Date.now()
      const timestamps = buckets.get(key) || []
      const recent = timestamps.filter((ts) => now - ts < windowMs)

      if (recent.length >= maxEvents) {
        buckets.set(key, recent)
        return false
      }

      recent.push(now)
      buckets.set(key, recent)
      return true
    },
    clear(key) {
      buckets.delete(key)
    },
  }
}

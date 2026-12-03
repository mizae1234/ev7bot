import { createHash, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'
import { env } from '@/lib/env'

/**
 * Extract the cron secret from request headers.
 * Accepts `Authorization: Bearer <secret>` or `x-cron-secret: <secret>`.
 * The secret is intentionally NOT read from the URL query string so it
 * never ends up in access logs, proxy logs or browser history.
 */
export function getCronSecretFromHeaders(headers: Headers): string | null {
  const auth = headers.get('authorization')
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim())
    if (match) return match[1].trim()
  }
  const custom = headers.get('x-cron-secret')
  return custom ? custom.trim() : null
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

/** Constant-time check of the request's cron secret against CRON_SECRET. */
export function isValidCronRequest(req: NextRequest): boolean {
  if (!env.CRON_SECRET) return false
  const provided = getCronSecretFromHeaders(req.headers)
  if (!provided) return false
  return timingSafeEqual(sha256(provided), sha256(env.CRON_SECRET))
}

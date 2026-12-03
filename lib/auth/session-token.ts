// ============================================================================
// Edge & Node Compatible HMAC-SHA256 Signed Cookie Utility (Zero External Deps)
// ============================================================================

export type AppUserRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER'

export interface SessionTokenPayload {
  purpose: 'session'
  lineUserId: string
  ev7UserId: number
  role: AppUserRole
  displayName: string
  iat: number
  exp: number
}

export interface PreAuthTokenPayload {
  purpose: 'preauth'
  lineUserId: string
  displayName: string
  iat: number
  exp: number
}

export const SESSION_COOKIE_NAME = 'ev7_session'
export const PREAUTH_COOKIE_NAME = 'ev7_preauth'

export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60 // 7 days
export const PREAUTH_MAX_AGE_SECONDS = 30 * 60          // 30 minutes

function getSigningSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim()
  if (explicit && explicit.length >= 16) {
    return explicit
  }

  const lineChannelSecret = process.env.LINE_CHANNEL_SECRET?.trim()
  if (
    lineChannelSecret &&
    lineChannelSecret.length >= 16 &&
    lineChannelSecret !== 'mock_secret' &&
    lineChannelSecret !== 'dummy-build-value'
  ) {
    return `${lineChannelSecret}::ev7-session-hmac-v1`
  }

  if (process.env.NODE_ENV !== 'production') {
    return 'ev7-local-dev-only-hmac-signing-secret-v1'
  }

  throw new Error('Missing cryptographic signing secret in production environment')
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(base64Url: string): Uint8Array | null {
  try {
    const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/')
    const padLen = (4 - (padded.length % 4)) % 4
    const binary = atob(padded + '='.repeat(padLen))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

function encodeUtf8Base64Url(str: string): string {
  return bytesToBase64Url(new TextEncoder().encode(str))
}

function decodeUtf8Base64Url(b64: string): string | null {
  const bytes = base64UrlToBytes(b64)
  if (!bytes) return null
  try {
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

async function signPayload(payloadObj: SessionTokenPayload | PreAuthTokenPayload): Promise<string> {
  const secret = getSigningSecret()
  const key = await importHmacKey(secret)
  const encodedPayload = encodeUtf8Base64Url(JSON.stringify(payloadObj))
  const sigBuffer = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(encodedPayload)
  )
  const encodedSig = bytesToBase64Url(new Uint8Array(sigBuffer))
  return `${encodedPayload}.${encodedSig}`
}

async function verifyRawToken(token: string | undefined | null): Promise<Record<string, unknown> | null> {
  if (!token || typeof token !== 'string') return null
  const dotIdx = token.indexOf('.')
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null

  const encodedPayload = token.slice(0, dotIdx)
  const encodedSig = token.slice(dotIdx + 1)
  const sigBytes = base64UrlToBytes(encodedSig)
  if (!sigBytes) return null

  try {
    const secret = getSigningSecret()
    const key = await importHmacKey(secret)
    const isValid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      new TextEncoder().encode(encodedPayload)
    )
    if (!isValid) return null

    const jsonStr = decodeUtf8Base64Url(encodedPayload)
    if (!jsonStr) return null
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>

    const nowSec = Math.floor(Date.now() / 1000)
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowSec) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export async function createSessionToken(params: {
  lineUserId: string
  ev7UserId: number
  role: AppUserRole
  displayName: string
}): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  return signPayload({
    purpose: 'session',
    lineUserId: params.lineUserId,
    ev7UserId: params.ev7UserId,
    role: params.role,
    displayName: params.displayName,
    iat: nowSec,
    exp: nowSec + SESSION_MAX_AGE_SECONDS,
  })
}

export async function createPreAuthToken(params: {
  lineUserId: string
  displayName: string
}): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  return signPayload({
    purpose: 'preauth',
    lineUserId: params.lineUserId,
    displayName: params.displayName,
    iat: nowSec,
    exp: nowSec + PREAUTH_MAX_AGE_SECONDS,
  })
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionTokenPayload | null> {
  const parsed = await verifyRawToken(token)
  if (!parsed || parsed.purpose !== 'session') return null
  if (
    typeof parsed.lineUserId !== 'string' ||
    !parsed.lineUserId ||
    typeof parsed.ev7UserId !== 'number' ||
    typeof parsed.role !== 'string'
  ) {
    return null
  }
  const roleUpper = parsed.role.toUpperCase()
  const role: AppUserRole =
    roleUpper === 'SUPER_ADMIN'
      ? 'SUPER_ADMIN'
      : roleUpper === 'ADMIN'
        ? 'ADMIN'
        : 'USER'

  return {
    purpose: 'session',
    lineUserId: parsed.lineUserId,
    ev7UserId: parsed.ev7UserId,
    role,
    displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
    iat: Number(parsed.iat),
    exp: Number(parsed.exp),
  }
}

export async function verifyPreAuthToken(
  token: string | undefined | null
): Promise<PreAuthTokenPayload | null> {
  const parsed = await verifyRawToken(token)
  if (!parsed || parsed.purpose !== 'preauth') return null
  if (typeof parsed.lineUserId !== 'string' || !parsed.lineUserId) return null

  return {
    purpose: 'preauth',
    lineUserId: parsed.lineUserId,
    displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
    iat: Number(parsed.iat),
    exp: Number(parsed.exp),
  }
}

export function getCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  }
}

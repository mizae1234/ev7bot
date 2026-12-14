import { NextRequest, NextResponse } from 'next/server'
import {
  PREAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyPreAuthToken,
  verifySessionToken,
  type AppUserRole,
  type PreAuthTokenPayload,
  type SessionTokenPayload,
} from './session-token'

export function isStrictLocalDevRequest(req?: NextRequest): boolean {
  if (process.env.NODE_ENV !== 'development') return false
  if (!req) return true
  const hostHeader = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  if (!hostHeader) return true
  if (hostHeader.startsWith('[::1]') || hostHeader === '::1') return true
  const hostname = hostHeader.split(':')[0].trim()
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.')
  )
}

export function getLocalDevFallbackSession(): SessionTokenPayload {
  const nowSec = Math.floor(Date.now() / 1000)
  return {
    purpose: 'session',
    lineUserId: 'dev_local_user',
    ev7UserId: 1,
    role: 'SUPER_ADMIN',
    displayName: 'คุณเนย (Local Dev)',
    iat: nowSec,
    exp: nowSec + 86400,
  }
}

export async function getVerifiedSession(req: NextRequest): Promise<SessionTokenPayload | null> {
  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value
  const verified = await verifySessionToken(cookieVal)
  if (verified) return verified
  if (isStrictLocalDevRequest(req)) {
    return getLocalDevFallbackSession()
  }
  return null
}

export async function getVerifiedOnboardingIdentity(
  req: NextRequest
): Promise<SessionTokenPayload | PreAuthTokenPayload | null> {
  const session = await getVerifiedSession(req)
  if (session) return session

  const preAuthVal = req.cookies.get(PREAUTH_COOKIE_NAME)?.value
  return verifyPreAuthToken(preAuthVal)
}

export async function requireApiSession(
  req: NextRequest,
  allowedRoles?: AppUserRole[]
): Promise<
  | { ok: true; session: SessionTokenPayload }
  | { ok: false; response: NextResponse }
> {
  const session = await getVerifiedSession(req)
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized: กรุณาเข้าสู่ระบบก่อนใช้งาน' },
        { status: 401 }
      ),
    }
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: คุณไม่มีสิทธิ์ดำเนินการในส่วนนี้' },
        { status: 403 }
      ),
    }
  }

  return { ok: true, session }
}

export interface VerifiedLineProfile {
  userId: string
  displayName: string
  pictureUrl?: string
  statusMessage?: string
}

/**
 * Verify a LINE OAuth2 / LIFF Access Token directly against LINE's official API.
 * Prevents any client-side spoofing of lineUserId and checks Channel ID binding.
 */
export async function verifyLineAccessTokenWithLineApi(
  accessToken: string
): Promise<VerifiedLineProfile | null> {
  const trimmed = accessToken.trim()
  if (!trimmed || trimmed.length < 20) return null

  // 1. Verify token validity & channel ownership
  const verifyRes = await fetch(
    `https://api.line.me/oauth2/v2.1/verify?access_token=${encodeURIComponent(trimmed)}`,
    { method: 'GET', cache: 'no-store' }
  )
  if (!verifyRes.ok) {
    return null
  }

  const verifyData = (await verifyRes.json()) as {
    client_id?: string
    expires_in?: number
  }

  if (!verifyData.expires_in || verifyData.expires_in <= 0) {
    return null
  }

  // Bind to configured LINE Login Channel ID (prefix of NEXT_PUBLIC_LINE_LIFF_ID before '-')
  const configuredLiffId = (process.env.NEXT_PUBLIC_LINE_LIFF_ID || '').trim()
  const expectedChannelId = configuredLiffId.split('-')[0]?.trim()
  if (
    expectedChannelId &&
    /^\d+$/.test(expectedChannelId) &&
    verifyData.client_id &&
    verifyData.client_id !== expectedChannelId
  ) {
    console.warn(
      `[Auth] Rejected LINE token from foreign channel: ${verifyData.client_id} !== ${expectedChannelId}`
    )
    return null
  }

  // 2. Fetch authentic LINE user profile using the verified token
  const profileRes = await fetch('https://api.line.me/v2/profile', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${trimmed}`,
    },
    cache: 'no-store',
  })

  if (!profileRes.ok) {
    return null
  }

  const profileData = (await profileRes.json()) as {
    userId?: string
    displayName?: string
    pictureUrl?: string
    statusMessage?: string
  }

  if (!profileData.userId || !profileData.displayName) {
    return null
  }

  return {
    userId: profileData.userId,
    displayName: profileData.displayName,
    pictureUrl: profileData.pictureUrl,
    statusMessage: profileData.statusMessage,
  }
}

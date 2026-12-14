import { NextRequest, NextResponse } from 'next/server'
import {
  PREAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyPreAuthToken,
  verifySessionToken,
  type AppUserRole,
} from '@/lib/auth/session-token'
import { getLocalDevFallbackSession, isStrictLocalDevRequest } from '@/lib/auth/server-auth'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const ONBOARDING_API_PATHS = new Set([
  '/api/liff/locations',
  '/api/liff/associate',
  '/api/liff/register-request',
  '/api/liff/register',
])

function getRequiredRolesForPath(pathname: string, method: string): AppUserRole[] | null {
  if (
    pathname.startsWith('/api/admin/users') ||
    pathname === '/api/chat-logs/usage'
  ) {
    return ['SUPER_ADMIN']
  }

  if (
    pathname.startsWith('/api/admin/') ||
    pathname.startsWith('/api/tasks') ||
    pathname === '/api/chat-logs' ||
    pathname === '/api/system-issues' ||
    (pathname === '/api/groups' && method !== 'GET')
  ) {
    return ['ADMIN', 'SUPER_ADMIN']
  }

  return null
}

function verifySameOriginOnMutate(req: NextRequest): boolean {
  if (!MUTATING_METHODS.has(req.method)) return true

  const origin = req.headers.get('origin')
  if (!origin) return true

  try {
    const originHost = new URL(origin).host.toLowerCase()
    const targetHost = (
      req.headers.get('x-forwarded-host') ||
      req.headers.get('host') ||
      ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase()

    return !targetHost || originHost === targetHost
  } catch {
    return false
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Strip any client-supplied internal identity headers to prevent spoofing
  const sanitizedHeaders = new Headers(req.headers)
  sanitizedHeaders.delete('x-ev7-user-id')
  sanitizedHeaders.delete('x-ev7-line-user-id')
  sanitizedHeaders.delete('x-ev7-role')
  sanitizedHeaders.delete('x-ev7-display-name')

  // 1. Public LIFF Bootstrap Config (returns ONLY public liffId)
  if (pathname === '/api/config' && req.method === 'GET') {
    return NextResponse.next({ request: { headers: sanitizedHeaders } })
  }

  // 2. Session Exchange / Check / Logout Endpoint
  if (pathname === '/api/auth/session') {
    if (!verifySameOriginOnMutate(req)) {
      return NextResponse.json({ error: 'Forbidden: Cross-origin request' }, { status: 403 })
    }
    return NextResponse.next({ request: { headers: sanitizedHeaders } })
  }

  // 3. LINE Official Webhook (Requires x-line-signature; HMAC verified in route handler)
  if (pathname === '/api/line/webhook') {
    if (req.method !== 'POST' || !req.headers.get('x-line-signature')) {
      return NextResponse.json({ error: 'Unauthorized webhook request' }, { status: 401 })
    }
    return NextResponse.next({ request: { headers: sanitizedHeaders } })
  }

  // 4. Scheduled Cron Endpoints (Requires secret in Authorization: Bearer / x-cron-secret header; verified against CRON_SECRET in handler)
  if (pathname.startsWith('/api/cron/')) {
    const authHeader = req.headers.get('authorization') || ''
    const secret = /^Bearer\s+\S+/i.test(authHeader) || req.headers.get('x-cron-secret')
    if (req.method !== 'GET' || !secret) {
      return NextResponse.json({ error: 'Unauthorized cron request' }, { status: 401 })
    }
    return NextResponse.next({ request: { headers: sanitizedHeaders } })
  }

  // 5. CSRF Origin check on all browser-mutating endpoints
  if (!verifySameOriginOnMutate(req)) {
    return NextResponse.json({ error: 'Forbidden: Invalid origin' }, { status: 403 })
  }

  // 6. Pre-registration Onboarding Paths (Require verified LINE pre-auth OR full session cookie)
  if (ONBOARDING_API_PATHS.has(pathname)) {
    const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value)
    const preAuth = session
      ? null
      : await verifyPreAuthToken(req.cookies.get(PREAUTH_COOKIE_NAME)?.value)

    if (!session && !preAuth) {
      return NextResponse.json(
        { error: 'Unauthorized: กรุณาเข้าสู่ระบบผ่าน LINE ก่อนทำรายการ' },
        { status: 401 }
      )
    }

    return NextResponse.next({ request: { headers: sanitizedHeaders } })
  }

  // 7. Default-Deny Gatekeeper: ALL other /api/* endpoints require a valid signed ev7_session cookie
  let session = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value)
  if (!session && isStrictLocalDevRequest(req)) {
    session = getLocalDevFallbackSession()
  }
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized: Authentication required' },
      { status: 401 }
    )
  }

  // 8. Role-Based Access Control (RBAC) enforcement
  const requiredRoles = getRequiredRolesForPath(pathname, req.method)
  if (requiredRoles && !requiredRoles.includes(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: คุณไม่มีสิทธิ์เข้าถึงส่วนนี้' },
      { status: 403 }
    )
  }

  // Forward verified identity headers for downstream logging/auditing
  sanitizedHeaders.set('x-ev7-user-id', String(session.ev7UserId))
  sanitizedHeaders.set('x-ev7-line-user-id', session.lineUserId)
  sanitizedHeaders.set('x-ev7-role', session.role)

  return NextResponse.next({
    request: {
      headers: sanitizedHeaders,
    },
  })
}

export const config = {
  matcher: ['/api/:path*'],
}

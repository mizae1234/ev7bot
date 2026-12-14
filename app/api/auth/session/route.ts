import { NextRequest, NextResponse } from 'next/server'
import {
  PREAUTH_COOKIE_NAME,
  PREAUTH_MAX_AGE_SECONDS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  createPreAuthToken,
  createSessionToken,
  getCookieOptions,
  type AppUserRole,
} from '@/lib/auth/session-token'
import {
  getVerifiedSession,
  isStrictLocalDevRequest,
  verifyLineAccessTokenWithLineApi,
} from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

function normalizeRole(rawRole?: string | null): AppUserRole {
  const upper = (rawRole || '').trim().toUpperCase()
  if (upper === 'SUPER_ADMIN') return 'SUPER_ADMIN'
  if (upper === 'ADMIN') return 'ADMIN'
  return 'USER'
}

function pickHigherRole(roleA: AppUserRole, roleB: AppUserRole): AppUserRole {
  const rank: Record<AppUserRole, number> = {
    SUPER_ADMIN: 3,
    ADMIN: 2,
    USER: 1,
  }
  return rank[roleA] >= rank[roleB] ? roleA : roleB
}

/**
 * GET /api/auth/session — Check current HttpOnly session cookie validity
 */
export async function GET(req: NextRequest) {
  const session = await getVerifiedSession(req)
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 })
  }

  const res = NextResponse.json({
    authenticated: true,
    user: {
      lineUserId: session.lineUserId,
      ev7UserId: session.ev7UserId,
      role: session.role,
      displayName: session.displayName,
    },
  })

  if (isStrictLocalDevRequest(req) && !req.cookies.get(SESSION_COOKIE_NAME)?.value) {
    const devToken = await createSessionToken({
      lineUserId: session.lineUserId,
      ev7UserId: session.ev7UserId,
      role: session.role,
      displayName: session.displayName,
    })
    res.cookies.set(SESSION_COOKIE_NAME, devToken, getCookieOptions(SESSION_MAX_AGE_SECONDS))
  }

  return res
}

/**
 * POST /api/auth/session — Exchange a verified LINE LIFF Access Token for a signed HttpOnly cookie
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      accessToken?: string
      devLocalLogin?: boolean
    }

    // Strict local-only development session (COMPLETELY disabled in production)
    if (body.devLocalLogin === true) {
      if (!isStrictLocalDevRequest(req)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      const devToken = await createSessionToken({
        lineUserId: 'dev_local_user',
        ev7UserId: 1,
        role: 'SUPER_ADMIN',
        displayName: 'คุณเนย (Local Dev)',
      })
      const res = NextResponse.json({
        authenticated: true,
        needsRegistration: false,
        user: {
          lineUserId: 'dev_local_user',
          ev7UserId: 1,
          role: 'SUPER_ADMIN',
          displayName: 'คุณเนย (Local Dev)',
        },
      })
      res.cookies.set(SESSION_COOKIE_NAME, devToken, getCookieOptions(SESSION_MAX_AGE_SECONDS))
      return res
    }

    if (!body.accessToken || typeof body.accessToken !== 'string') {
      return NextResponse.json({ error: 'Missing LINE accessToken' }, { status: 400 })
    }

    // 1. Cryptographically verify the token & fetch real profile from LINE servers
    const lineProfile = await verifyLineAccessTokenWithLineApi(body.accessToken)
    if (!lineProfile) {
      return NextResponse.json(
        { error: 'Invalid or expired LINE access token' },
        { status: 401 }
      )
    }

    // 2. Check / upsert registration in PostgreSQL (without re-activating suspended accounts!)
    let ev7UserId: number | null = null
    let pgRole: AppUserRole = 'USER'
    let isPgSuspended = false

    try {
      const { prisma } = await import('@/lib/prisma')
      const existing = await prisma.lineRegistration.findUnique({
        where: { lineUserId: lineProfile.userId },
      })

      if (existing) {
        if (!existing.isActive) {
          isPgSuspended = true
        } else {
          const updated = await prisma.lineRegistration.update({
            where: { id: existing.id },
            data: {
              displayName: lineProfile.displayName,
              pictureUrl: lineProfile.pictureUrl || existing.pictureUrl,
              statusMessage: lineProfile.statusMessage || existing.statusMessage,
            },
          })
          ev7UserId = updated.ev7UserId
          pgRole = normalizeRole(updated.role)
        }
      } else {
        const created = await prisma.lineRegistration.create({
          data: {
            lineUserId: lineProfile.userId,
            displayName: lineProfile.displayName,
            pictureUrl: lineProfile.pictureUrl || null,
            statusMessage: lineProfile.statusMessage || null,
            system: 'EV7',
            isActive: true,
            role: 'USER',
          },
        })
        ev7UserId = created.ev7UserId
        pgRole = normalizeRole(created.role)
      }
    } catch (pgErr) {
      console.warn('[Auth Session] PostgreSQL lookup warning, checking SQL Server:', pgErr)
    }

    if (isPgSuspended) {
      return NextResponse.json(
        { error: 'บัญชีผู้ใช้งานนี้ถูกระงับสิทธิ์การใช้งาน กรุณาติดต่อผู้ดูแลระบบ' },
        { status: 403 }
      )
    }

    // 3. Verify & enrich from SQL Server dbo.EV_User
    let sqlRole: AppUserRole = 'USER'
    let sqlActive = true

    try {
      const { getMSSQLPool, sql } = await import('@/lib/mssql')
      const pool = await getMSSQLPool()
      if (pool) {
        if (ev7UserId) {
          const uRes = await pool
            .request()
            .input('uid', sql.Int, ev7UserId)
            .query(`
              SELECT UserID, RoleCode, IsActive
              FROM dbo.EV_User
              WHERE UserID = @uid
            `)
          if (uRes.recordset.length > 0) {
            const row = uRes.recordset[0]
            sqlActive = row.IsActive === true || row.IsActive === 1
            sqlRole = normalizeRole(row.RoleCode)
          }
        } else {
          // Fallback: check if EV_User already has LineUserId linked
          const lRes = await pool
            .request()
            .input('lineId', sql.NVarChar(100), lineProfile.userId)
            .query(`
              SELECT TOP 1 UserID, RoleCode, IsActive
              FROM dbo.EV_User
              WHERE LineUserId = @lineId AND IsActive = 1
            `)
          if (lRes.recordset.length > 0) {
            ev7UserId = Number(lRes.recordset[0].UserID)
            sqlRole = normalizeRole(lRes.recordset[0].RoleCode)
          }
        }
      }
    } catch (sqlErr) {
      console.warn('[Auth Session] SQL Server EV_User lookup warning:', sqlErr)
    }

    if (!sqlActive) {
      return NextResponse.json(
        { error: 'บัญชีพนักงานของคุณถูกปิดการใช้งานในระบบหลัก' },
        { status: 403 }
      )
    }

    // 4. If user has not yet linked an employee account (ev7UserId is null),
    //    issue a short-lived Pre-Auth cookie ONLY for /liff/register onboarding.
    if (!ev7UserId) {
      const preAuthToken = await createPreAuthToken({
        lineUserId: lineProfile.userId,
        displayName: lineProfile.displayName,
      })
      const res = NextResponse.json({
        authenticated: false,
        needsRegistration: true,
        profile: lineProfile,
      })
      res.cookies.set(
        PREAUTH_COOKIE_NAME,
        preAuthToken,
        getCookieOptions(PREAUTH_MAX_AGE_SECONDS)
      )
      res.cookies.delete(SESSION_COOKIE_NAME)
      return res
    }

    // 5. Mint full authenticated HttpOnly session cookie
    const finalRole = pickHigherRole(pgRole, sqlRole)
    const sessionToken = await createSessionToken({
      lineUserId: lineProfile.userId,
      ev7UserId,
      role: finalRole,
      displayName: lineProfile.displayName,
    })

    const res = NextResponse.json({
      authenticated: true,
      needsRegistration: false,
      user: {
        lineUserId: lineProfile.userId,
        ev7UserId,
        role: finalRole,
        displayName: lineProfile.displayName,
        pictureUrl: lineProfile.pictureUrl || null,
      },
    })

    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(SESSION_MAX_AGE_SECONDS))
    res.cookies.delete(PREAUTH_COOKIE_NAME)
    return res
  } catch (error: unknown) {
    console.error('[POST /api/auth/session Error]', error)
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการตรวจสอบสิทธิ์เข้าสู่ระบบ' },
      { status: 500 }
    )
  }
}

/**
 * DELETE /api/auth/session — Logout and clear cookies
 */
export async function DELETE() {
  const res = NextResponse.json({ success: true })
  res.cookies.delete(SESSION_COOKIE_NAME)
  res.cookies.delete(PREAUTH_COOKIE_NAME)
  return res
}

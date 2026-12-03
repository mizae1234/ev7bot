import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getMSSQLWritePool, sql } from '@/lib/mssql'
import { getVerifiedOnboardingIdentity } from '@/lib/auth/server-auth'
import {
  PREAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  getCookieOptions,
  type AppUserRole,
} from '@/lib/auth/session-token'

export const dynamic = 'force-dynamic'

function normalizeRole(rawRole?: string | null): AppUserRole {
  const upper = (rawRole || '').trim().toUpperCase()
  if (upper === 'SUPER_ADMIN') return 'SUPER_ADMIN'
  if (upper === 'ADMIN') return 'ADMIN'
  return 'USER'
}

export async function POST(req: NextRequest) {
  try {
    // Must carry verified onboarding/session cookie minted from real LINE Access Token
    const identity = await getVerifiedOnboardingIdentity(req)
    if (!identity) {
      return NextResponse.json(
        { error: 'กรุณาเปิดใช้งานผ่าน LINE Application เพื่อยืนยันตัวตนก่อนผูกบัญชี' },
        { status: 401 }
      )
    }

    const { action, displayName, email, password } = await req.json()
    const verifiedLineUserId = identity.lineUserId
    const verifiedDisplayName = displayName || identity.displayName

    if (action !== 'link') {
      return NextResponse.json(
        { error: 'ระบบอนุญาตเฉพาะการผูกบัญชีพนักงานที่มีอยู่แล้ว หรือส่งคำขออนุมัติใหม่' },
        { status: 400 }
      )
    }

    if (!email || !password) {
      return NextResponse.json({ error: 'กรุณากรอกอีเมลและรหัสผ่าน' }, { status: 400 })
    }

    const pool = await getMSSQLWritePool()
    if (!pool) {
      return NextResponse.json({ error: 'ไม่สามารถเชื่อมต่อฐานข้อมูล SQL Server ได้' }, { status: 500 })
    }

    const userReq = pool.request()
    userReq.input('email', sql.VarChar, String(email).trim())
    userReq.input('password', sql.VarChar, String(password))
    const userRes = await userReq.query(`
      SELECT UserID, RoleCode
      FROM dbo.EV_User
      WHERE UserEmail = @email AND UserPassword = @password AND IsActive = 1
    `)

    if (userRes.recordset.length === 0) {
      return NextResponse.json(
        { error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีของคุณถูกระงับการใช้งาน' },
        { status: 400 }
      )
    }

    const dbUserId = Number(userRes.recordset[0].UserID)
    const sqlRole = normalizeRole(userRes.recordset[0].RoleCode)

    try {
      const updSqlReq = pool.request()
      updSqlReq.input('userId', sql.Int, dbUserId)
      updSqlReq.input('lineUserId', sql.VarChar, verifiedLineUserId)
      await updSqlReq.query(`
        UPDATE dbo.EV_User
        SET LineUserId = @lineUserId, ModifiedDatetime = GETDATE()
        WHERE UserID = @userId
      `)
    } catch (sqlErr: unknown) {
      console.warn(
        '[Liff Associate] Denied or failed to update SQL Server EV_User LineUserId:',
        sqlErr instanceof Error ? sqlErr.message : sqlErr
      )
    }

    const existingReg = await prisma.lineRegistration.findUnique({
      where: { lineUserId: verifiedLineUserId },
    })

    if (existingReg && !existingReg.isActive) {
      return NextResponse.json(
        { error: 'บัญชี LINE นี้ถูกระงับสิทธิ์การใช้งาน กรุณาติดต่อผู้ดูแลระบบ' },
        { status: 403 }
      )
    }

    const updatedReg = await prisma.lineRegistration.upsert({
      where: { lineUserId: verifiedLineUserId },
      update: {
        displayName: verifiedDisplayName || null,
        ev7UserId: dbUserId,
      },
      create: {
        lineUserId: verifiedLineUserId,
        displayName: verifiedDisplayName || null,
        system: 'EV7',
        isActive: true,
        ev7UserId: dbUserId,
        role: sqlRole,
      },
    })

    const pgRole = normalizeRole(updatedReg.role)
    const finalRole: AppUserRole =
      pgRole === 'SUPER_ADMIN' || sqlRole === 'SUPER_ADMIN'
        ? 'SUPER_ADMIN'
        : pgRole === 'ADMIN' || sqlRole === 'ADMIN'
          ? 'ADMIN'
          : 'USER'

    // Upgrade user to full authenticated HttpOnly session cookie immediately
    const sessionToken = await createSessionToken({
      lineUserId: verifiedLineUserId,
      ev7UserId: dbUserId,
      role: finalRole,
      displayName: verifiedDisplayName || '',
    })

    const res = NextResponse.json({
      success: true,
      message: 'ผูกบัญชีสำเร็จเรียบร้อยแล้ว!',
      registration: updatedReg,
    })
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, getCookieOptions(SESSION_MAX_AGE_SECONDS))
    res.cookies.delete(PREAUTH_COOKIE_NAME)
    return res
  } catch (err: unknown) {
    console.error('[Liff Associate API Error]', err)
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดภายในระบบในการผูกบัญชี' },
      { status: 500 }
    )
  }
}

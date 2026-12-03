import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getMSSQLPool, sql } from '@/lib/mssql'
import { getVerifiedOnboardingIdentity } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const identity = await getVerifiedOnboardingIdentity(req)
    if (!identity) {
      return NextResponse.json(
        { error: 'กรุณาเปิดใช้งานผ่าน LINE Application เพื่อยืนยันตัวตนก่อนลงทะเบียน' },
        { status: 401 }
      )
    }

    const { displayName, email, password, firstName, lastName, branchCode } = await req.json()
    const verifiedLineUserId = identity.lineUserId

    if (!email || !password || !firstName || !lastName || !branchCode) {
      return NextResponse.json(
        { error: 'กรุณากรอกข้อมูลให้ครบถ้วนและเลือกสาขา' },
        { status: 400 }
      )
    }

    const pool = await getMSSQLPool()
    if (!pool) {
      return NextResponse.json(
        { error: 'ไม่สามารถเชื่อมต่อฐานข้อมูล SQL Server ได้' },
        { status: 500 }
      )
    }

    const checkLineSql = pool.request()
    checkLineSql.input('lineUserId', sql.VarChar, verifiedLineUserId)
    const lineSqlRes = await checkLineSql.query(`
      SELECT UserID FROM dbo.EV_User WHERE LineUserId = @lineUserId AND IsActive = 1
    `)
    if (lineSqlRes.recordset.length > 0) {
      return NextResponse.json(
        { error: 'บัญชี LINE นี้ถูกเชื่อมโยงใช้งานในระบบแล้ว' },
        { status: 400 }
      )
    }

    const linePgRes = await prisma.lineRegistration.findUnique({
      where: { lineUserId: verifiedLineUserId },
    })
    if (linePgRes && linePgRes.ev7UserId) {
      return NextResponse.json(
        { error: 'บัญชี LINE นี้ถูกลงทะเบียนไว้ในระบบแล้ว' },
        { status: 400 }
      )
    }

    const trimmedEmail = String(email).trim()
    const checkEmailSql = pool.request()
    checkEmailSql.input('email', sql.VarChar, trimmedEmail)
    const emailSqlRes = await checkEmailSql.query(`
      SELECT UserID FROM dbo.EV_User WHERE UserEmail = @email AND IsActive = 1
    `)
    if (emailSqlRes.recordset.length > 0) {
      return NextResponse.json(
        { error: 'อีเมลผู้ใช้งานนี้มีอยู่ในระบบแล้ว' },
        { status: 400 }
      )
    }

    const emailPgPending = await prisma.registrationRequest.findFirst({
      where: {
        email: trimmedEmail,
        status: 'PENDING',
        lineUserId: { not: verifiedLineUserId },
      },
    })
    if (emailPgPending) {
      return NextResponse.json(
        { error: 'อีเมลนี้กำลังอยู่ระหว่างรออนุมัติสิทธิ์การใช้งาน' },
        { status: 400 }
      )
    }

    await prisma.registrationRequest.upsert({
      where: { lineUserId: verifiedLineUserId },
      update: {
        displayName: displayName || identity.displayName || null,
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: trimmedEmail,
        password: String(password),
        branchCode: String(branchCode),
        status: 'PENDING',
        updatedAt: new Date(),
      },
      create: {
        lineUserId: verifiedLineUserId,
        displayName: displayName || identity.displayName || null,
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: trimmedEmail,
        password: String(password),
        branchCode: String(branchCode),
        status: 'PENDING',
      },
    })

    return NextResponse.json({
      success: true,
      message: 'ลงทะเบียนสำเร็จ! กรุณารอผู้ดูแลระบบตรวจสอบและอนุมัติสิทธิ์การเข้าใช้งานระบบนะคะ',
    })
  } catch (error) {
    console.error('[API Register Request Error]', error)
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดภายในระบบในการส่งคำขอ' },
      { status: 500 }
    )
  }
}

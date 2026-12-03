import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req)
  if (!auth.ok) return auth.response

  const { session } = auth

  let pictureUrl: string | null = null
  try {
    const reg = await prisma.lineRegistration.findUnique({
      where: { lineUserId: session.lineUserId },
      select: { pictureUrl: true },
    })
    pictureUrl = reg?.pictureUrl || null
  } catch {
    // ignore optional picture lookup failure
  }

  return NextResponse.json({
    userId: session.lineUserId,
    role: session.role,
    isActive: true,
    displayName: session.displayName,
    pictureUrl,
  })
}

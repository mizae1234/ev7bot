import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    // Fetch active users and groups
    const [users, groups] = await Promise.all([
      prisma.lineRegistration.findMany({
        where: { isActive: true },
        select: {
          lineUserId: true,
          displayName: true,
          pictureUrl: true,
        },
        orderBy: { displayName: 'asc' }
      }),
      prisma.lineGroup.findMany({
        where: { isActive: true },
        select: {
          groupId: true,
          groupName: true,
        },
        orderBy: { groupName: 'asc' }
      })
    ])

    return NextResponse.json({
      success: true,
      users,
      groups,
    })
  } catch (error) {
    console.error('[Admin Recipients API Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

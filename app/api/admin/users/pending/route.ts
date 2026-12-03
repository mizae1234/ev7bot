import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const pendingRequests = await prisma.registrationRequest.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'desc' }
    })

    return NextResponse.json({ success: true, requests: pendingRequests })
  } catch (error) {
    console.error('[Admin Pending Users API GET Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

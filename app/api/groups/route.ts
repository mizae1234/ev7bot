import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiSession(req)
    if (!auth.ok) return auth.response

    const groups = await prisma.lineGroup.findMany({
      orderBy: { createdAt: 'desc' },
    })
    return NextResponse.json(groups)
  } catch (error) {
    console.error('[Groups API Error]', error)
    return NextResponse.json({ error: 'Failed to fetch groups' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const { id, enableReport, enableClaimLog, enableGateLog, enableChat } = await req.json()

    if (!id) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 })
    }

    const data: Record<string, boolean> = {}
    if (typeof enableReport === 'boolean') data.enableReport = enableReport
    if (typeof enableClaimLog === 'boolean') data.enableClaimLog = enableClaimLog
    if (typeof enableGateLog === 'boolean') data.enableGateLog = enableGateLog
    if (typeof enableChat === 'boolean') data.enableChat = enableChat

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Missing setting value' }, { status: 400 })
    }

    const updated = await prisma.lineGroup.update({
      where: { id: Number(id) },
      data,
    })

    return NextResponse.json(updated)
  } catch (error) {
    console.error('[Groups API Error]', error)
    return NextResponse.json({ error: 'Failed to update group' }, { status: 500 })
  }
}

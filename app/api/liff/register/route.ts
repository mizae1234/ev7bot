import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getVerifiedOnboardingIdentity } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    // Only allow verified LINE identity from signed session/preauth cookie
    const identity = await getVerifiedOnboardingIdentity(req)
    if (!identity) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { displayName, pictureUrl, statusMessage } = await req.json()
    const verifiedUserId = identity.lineUserId

    const existing = await prisma.lineRegistration.findUnique({
      where: { lineUserId: verifiedUserId },
    })

    if (existing && !existing.isActive) {
      return NextResponse.json({ error: 'Account suspended' }, { status: 403 })
    }

    const reg = await prisma.lineRegistration.upsert({
      where: { lineUserId: verifiedUserId },
      update: {
        displayName: displayName || identity.displayName,
        pictureUrl: pictureUrl || existing?.pictureUrl || null,
        statusMessage: statusMessage || existing?.statusMessage || null,
      },
      create: {
        lineUserId: verifiedUserId,
        displayName: displayName || identity.displayName,
        pictureUrl: pictureUrl || null,
        statusMessage: statusMessage || null,
        system: 'EV7',
        isActive: true,
      },
    })

    return NextResponse.json({ success: true, registration: reg })
  } catch (error) {
    console.error('[LIFF Register API Error]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  // 1. Require authenticated employee session
  const auth = await requireApiSession(req)
  if (!auth.ok) return auth.response

  // 2. Require browser same-origin fetch metadata (blocks raw curl / cross-site requests)
  const site = req.headers.get('sec-fetch-site')
  if (process.env.NODE_ENV === 'production' && site !== 'same-origin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  return NextResponse.json(
    {
      url: process.env.EV7_CORE_API_URL || '',
      token: process.env.EV7_CORE_API_TOKEN || '',
    },
    { headers: { 'Cache-Control': 'no-store, private' } }
  )
}

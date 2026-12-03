import { NextRequest, NextResponse } from 'next/server'
import { env } from '@/lib/env'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req)
  if (!auth.ok) return auth.response

  const { session } = auth
  const spacesEndpoint = env.SPACES_ENDPOINT || 'https://sgp1.digitaloceanspaces.com'
  const spacesBucket = env.SPACES_BUCKET || 'space-ev7tracking-prod'
  const spacesCdn = spacesEndpoint.replace('https://', `https://${spacesBucket}.`)

  return NextResponse.json({
    authenticated: true,
    ev7UserId: session.ev7UserId,
    ev7UserName: session.displayName,
    role: session.role,
    spacesCdn,
  })
}

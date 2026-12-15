import { NextRequest, NextResponse } from 'next/server'
import { requireApiSession } from '@/lib/auth/server-auth'
import { getMaintenanceBacklogTrendReport } from '@/lib/performance/maintenance-backlog-service'
import type { CompanyFilter } from '@/lib/performance/types'

export const dynamic = 'force-dynamic'

function parseCompany(raw: string | null): CompanyFilter {
  const upper = (raw || 'ALL').trim().toUpperCase()
  if (upper === 'EV7' || upper === 'GI') return upper
  return 'ALL'
}

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req)
  if (!auth.ok) return auth.response

  try {
    const { searchParams } = new URL(req.url)
    const rawMonths = parseInt(searchParams.get('months') || '6', 10)
    const months = Number.isFinite(rawMonths) ? Math.min(Math.max(rawMonths, 3), 24) : 6
    const includeCurrentMonth = searchParams.get('includeCurrent') === '1'
    const includeDetails = searchParams.get('includeDetails') === '1'

    const company = parseCompany(searchParams.get('company'))
    const project = (searchParams.get('project') || 'ALL').trim() || 'ALL'
    const model = (searchParams.get('model') || 'ALL').trim() || 'ALL'

    const report = await getMaintenanceBacklogTrendReport({
      months,
      includeCurrentMonth,
      includeDetails,
      company,
      project,
      model,
    })

    if (!includeDetails) {
      return NextResponse.json({
        ...report,
        backlogDetails: [],
        completedDetails: [],
      })
    }

    return NextResponse.json(report)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการคำนวณเทรนด์งานค้างซ่อม'
    console.error('[GET /api/performance/maintenance-backlog Error]', err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

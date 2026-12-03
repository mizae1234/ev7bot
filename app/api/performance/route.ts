import { NextRequest, NextResponse } from 'next/server'
import { getBangkokTodayParts } from '@/lib/performance/date-buckets'
import { getPerformanceReportData } from '@/lib/performance/performance-service'
import type { CompanyFilter, PerformanceQueryFilters, PeriodGranularity } from '@/lib/performance/types'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function parseGranularity(raw: string | null): PeriodGranularity {
  return raw === 'weekly' ? 'weekly' : 'monthly'
}

function parseCompany(raw: string | null): CompanyFilter {
  if (raw === 'EV7' || raw === 'GI') return raw
  return 'ALL'
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const today = getBangkokTodayParts()

    const granularity = parseGranularity(searchParams.get('granularity'))
    const rawYear = parseInt(searchParams.get('year') || '', 10)
    const year = !isNaN(rawYear) && rawYear >= 2020 && rawYear <= 2100 ? rawYear : today.year

    const rawWeeks = parseInt(searchParams.get('weeks') || '', 10)
    const weeks = !isNaN(rawWeeks) ? Math.min(Math.max(rawWeeks, 4), 52) : 12

    const company = parseCompany(searchParams.get('company'))
    const project = (searchParams.get('project') || 'ALL').trim() || 'ALL'
    const model = (searchParams.get('model') || 'ALL').trim() || 'ALL'

    const filters: PerformanceQueryFilters = {
      granularity,
      year,
      weeks,
      company,
      project,
      model,
    }

    const report = await getPerformanceReportData(filters)

    return NextResponse.json(report, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('[GET /api/performance Error]', error)
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูลวิเคราะห์ผลการดำเนินงานได้', details: message },
      { status: 500 }
    )
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { RAW_DATASET_DEFINITIONS } from '@/lib/performance/chart-configs'
import { getBangkokTodayParts } from '@/lib/performance/date-buckets'
import { getRawPerformanceDatasets } from '@/lib/performance/raw-data-service'
import type { CompanyFilter, RawDatasetKey } from '@/lib/performance/types'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const VALID_DATASETS = new Set<RawDatasetKey>(
  RAW_DATASET_DEFINITIONS.map((d) => d.key)
)

function isIsoDate(val: string | null): val is string {
  return !!val && /^\d{4}-\d{2}-\d{2}$/.test(val)
}

function parseCompany(raw: string | null): CompanyFilter {
  if (raw === 'EV7' || raw === 'GI') return raw
  return 'ALL'
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const today = getBangkokTodayParts()

    const rawDatasetsParam = searchParams.get('datasets') || ''
    const requested = rawDatasetsParam
      .split(',')
      .map((s) => s.trim() as RawDatasetKey)
      .filter((k) => VALID_DATASETS.has(k))

    const datasets: RawDatasetKey[] =
      requested.length > 0 ? requested : Array.from(VALID_DATASETS)

    const startDate = isIsoDate(searchParams.get('startDate'))
      ? (searchParams.get('startDate') as string)
      : `${today.year}-01-01`
    const endDate = isIsoDate(searchParams.get('endDate'))
      ? (searchParams.get('endDate') as string)
      : `${today.year}-12-31`

    const company = parseCompany(searchParams.get('company'))
    const project = (searchParams.get('project') || 'ALL').trim() || 'ALL'
    const model = (searchParams.get('model') || 'ALL').trim() || 'ALL'

    const payload = await getRawPerformanceDatasets({
      datasets,
      startDate,
      endDate,
      company,
      project,
      model,
    })

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('[GET /api/performance/raw Error]', error)
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูลดิบ (Raw Data) ได้', details: message },
      { status: 500 }
    )
  }
}

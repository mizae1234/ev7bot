import { getMSSQLPool, getMSSQLReadOnlyPool, sql } from '@/lib/mssql'
import { env } from '@/lib/env'
import {
  buildForward12MonthBuckets,
  buildMonthlyBuckets,
  buildWeeklyBuckets,
  getBangkokTodayParts,
} from './date-buckets'
import type {
  CategoryBreakdownItem,
  CompliancePillarStat,
  DateBucketMeta,
  GaragePerformanceRow,
  PeriodGranularity,
  PeriodKpiComparison,
  PerformanceFilterOptions,
  PerformanceQueryFilters,
  PerformanceReportResponse,
  PerformanceTimeSeriesPoint,
  PortfolioLiveSnapshot,
} from './types'

/**
 * Standard Company Classification SQL Expression (follows AGENTS.md rule):
 * - Demo / Display = GI
 * - Waiting for GR = GI
 * - Production & Pending = GI
 * - Everything else = EV7
 */
export function derivedCompanyExpr(alias: string): string {
  return `(CASE
    WHEN ${alias}.Status IN ('WAITING_FOR_GR', 'PRODUCTION', 'PENDING', 'Demo', 'Display')
      OR ${alias}.StatusType IN ('AVAILABLE_SHOWROOM', 'DEMO', 'PRODUCTION', 'PENDING')
      OR ${alias}.StatusType LIKE '%PENDING%'
    THEN 'GI'
    ELSE 'EV7'
  END)`
}

/**
 * Deterministic SQL bucket expression in Bangkok local date (stored directly in SQL Server).
 * - monthly -> 'YYYY-MM'
 * - weekly  -> 'YYYY-MM-DD' (Monday start, independent of @@DATEFIRST because 1900-01-01 was Monday)
 */
export function sqlBucketExpr(colExpr: string, granularity: PeriodGranularity): string {
  if (granularity === 'monthly') {
    return `CONVERT(VARCHAR(7), ${colExpr}, 23)`
  }
  return `CONVERT(VARCHAR(10), DATEADD(day, -((DATEDIFF(day, '19000101', CAST(${colExpr} AS DATE))) % 7), CAST(${colExpr} AS DATE)), 23)`
}

export function bindInventoryFilters(
  req: sql.Request,
  alias: string,
  filters: Pick<PerformanceQueryFilters, 'company' | 'project' | 'model'>
): string {
  const clauses: string[] = []

  if (filters.company !== 'ALL') {
    req.input('companyFilter', sql.VarChar(10), filters.company)
    clauses.push(`${derivedCompanyExpr(alias)} = @companyFilter`)
  }

  if (filters.project && filters.project !== 'ALL') {
    req.input('projectFilter', sql.NVarChar(100), filters.project)
    clauses.push(`ISNULL(NULLIF(LTRIM(RTRIM(${alias}.ProjectType)), ''), N'ไม่ระบุ') = @projectFilter`)
  }

  if (filters.model && filters.model !== 'ALL') {
    req.input('modelFilter', sql.NVarChar(150), filters.model)
    clauses.push(`ISNULL(NULLIF(LTRIM(RTRIM(${alias}.Model)), ''), N'ไม่ระบุ') = @modelFilter`)
  }

  return clauses.length > 0 ? ` AND ${clauses.join(' AND ')}` : ''
}

function createEmptySeriesPoint(meta: DateBucketMeta): PerformanceTimeSeriesPoint {
  return {
    ...meta,
    deliveryPlan: 0,
    deliveryTotal: 0,
    deliveryNew: 0,
    deliveryUsed: 0,
    prevDeliveryTotal: 0,
    returnsTotal: 0,
    returnsNormal: 0,
    returnsLineman: 0,
    repossessions: 0,
    netFleetAddition: 0,
    repairsReported: 0,
    repairsCompleted: 0,
    repairsHeavy: 0,
    repairsAccident: 0,
    avgRepairDays: 0,
    prevRepairsCompleted: 0,
    replacementsOut: 0,
    replacementsReturned: 0,
    policyRenewals: 0,
    insuranceExpiring: 0,
    actExpiring: 0,
    vehicleTaxExpiring: 0,
    meterTaxExpiring: 0,
  }
}

function computeDeltaPercent(latest: number, previous: number): number | null {
  if (previous === 0) {
    return latest > 0 ? 100 : null
  }
  return Math.round(((latest - previous) / Math.abs(previous)) * 1000) / 10
}

function buildExecutiveKpis(
  series: PerformanceTimeSeriesPoint[],
  granularity: PeriodGranularity
): PeriodKpiComparison[] {
  const todayStr = getBangkokTodayParts().dateStr
  const elapsedIndices = series
    .map((pt, idx) => (pt.startDate <= todayStr ? idx : -1))
    .filter((idx) => idx >= 0)

  const latestIdx =
    elapsedIndices.length > 0 ? elapsedIndices[elapsedIndices.length - 1] : Math.max(0, series.length - 1)
  const prevIdx = latestIdx > 0 ? latestIdx - 1 : -1

  const latestPt = series[latestIdx]
  const prevPt = prevIdx >= 0 ? series[prevIdx] : null
  const compareUnitLabel = granularity === 'monthly' ? 'เทียบเดือนก่อน (MoM)' : 'เทียบสัปดาห์ก่อน (WoW)'

  const sumBy = (getter: (p: PerformanceTimeSeriesPoint) => number): number =>
    series.reduce((acc, item) => acc + getter(item), 0)

  const totalPlan = sumBy((p) => p.deliveryPlan)
  const totalDelivered = sumBy((p) => p.deliveryTotal)
  const planAchievementPct = totalPlan > 0 ? Math.round((totalDelivered / totalPlan) * 1000) / 10 : 0

  const totalRepairsReported = sumBy((p) => p.repairsReported)
  const totalRepairsCompleted = sumBy((p) => p.repairsCompleted)
  const repairClosurePct =
    totalRepairsReported > 0 ? Math.round((totalRepairsCompleted / totalRepairsReported) * 1000) / 10 : 0

  const elapsedWithRepairDays = series.filter((p) => p.startDate <= todayStr && p.avgRepairDays > 0)
  const overallMttr =
    elapsedWithRepairDays.length > 0
      ? Math.round(
          (elapsedWithRepairDays.reduce((acc, p) => acc + p.avgRepairDays, 0) /
            elapsedWithRepairDays.length) *
            10
        ) / 10
      : 0

  const totalPolicyDue = sumBy(
    (p) => p.insuranceExpiring + p.actExpiring + p.vehicleTaxExpiring + p.meterTaxExpiring
  )

  return [
    {
      id: 'delivery-total',
      label: 'ส่งมอบสำเร็จรวม (Actual)',
      subLabel:
        totalPlan > 0
          ? `บรรลุแผน ${planAchievementPct}% จากเป้า ${totalPlan.toLocaleString()} คัน`
          : compareUnitLabel,
      unit: 'คัน',
      icon: '🚚',
      accent: 'emerald',
      periodTotal: totalDelivered,
      latestValue: latestPt?.deliveryTotal ?? 0,
      previousValue: prevPt?.deliveryTotal ?? 0,
      deltaPercent: prevPt ? computeDeltaPercent(latestPt.deliveryTotal, prevPt.deliveryTotal) : null,
      positiveDirection: 'up',
      sparklineKey: 'deliveryTotal',
    },
    {
      id: 'net-fleet-growth',
      label: 'เติบโตสุทธิพอร์ตเช่า (Net)',
      subLabel: `ส่งมอบ ${totalDelivered.toLocaleString()} − รับคืนรวม ${sumBy((p) => p.returnsTotal).toLocaleString()} คัน`,
      unit: 'คัน',
      icon: '📈',
      accent: 'indigo',
      periodTotal: sumBy((p) => p.netFleetAddition),
      latestValue: latestPt?.netFleetAddition ?? 0,
      previousValue: prevPt?.netFleetAddition ?? 0,
      deltaPercent: prevPt ? computeDeltaPercent(latestPt.netFleetAddition, prevPt.netFleetAddition) : null,
      positiveDirection: 'up',
      sparklineKey: 'netFleetAddition',
    },
    {
      id: 'returns-repossess',
      label: 'รับคืนรถปกติ & ยึดรถคืน',
      subLabel: `คืนปกติ ${sumBy((p) => p.returnsNormal).toLocaleString()} | ยึดคืน ${sumBy((p) => p.repossessions).toLocaleString()} คัน`,
      unit: 'คัน',
      icon: '🔄',
      accent: 'rose',
      periodTotal: sumBy((p) => p.returnsNormal + p.repossessions),
      latestValue: (latestPt?.returnsNormal ?? 0) + (latestPt?.repossessions ?? 0),
      previousValue: (prevPt?.returnsNormal ?? 0) + (prevPt?.repossessions ?? 0),
      deltaPercent: prevPt
        ? computeDeltaPercent(
            latestPt.returnsNormal + latestPt.repossessions,
            prevPt.returnsNormal + prevPt.repossessions
          )
        : null,
      positiveDirection: 'down',
      sparklineKey: 'returnsNormal',
    },
    {
      id: 'repairs-completed',
      label: 'ซ่อมเสร็จปิดงาน',
      subLabel: `อัตราปิดจบ ${repairClosurePct}% (แจ้งใหม่ ${totalRepairsReported.toLocaleString()} ใบงาน)`,
      unit: 'ใบงาน',
      icon: '🔧',
      accent: 'sky',
      periodTotal: totalRepairsCompleted,
      latestValue: latestPt?.repairsCompleted ?? 0,
      previousValue: prevPt?.repairsCompleted ?? 0,
      deltaPercent: prevPt ? computeDeltaPercent(latestPt.repairsCompleted, prevPt.repairsCompleted) : null,
      positiveDirection: 'up',
      sparklineKey: 'repairsCompleted',
    },
    {
      id: 'replacement-and-mttr',
      label: 'จ่ายรถทดแทนออก',
      subLabel: `เวลาซ่อมเฉลี่ย (MTTR): ${overallMttr} วัน`,
      unit: 'คัน',
      icon: '🚗',
      accent: 'amber',
      periodTotal: sumBy((p) => p.replacementsOut),
      latestValue: latestPt?.replacementsOut ?? 0,
      previousValue: prevPt?.replacementsOut ?? 0,
      deltaPercent: prevPt ? computeDeltaPercent(latestPt.replacementsOut, prevPt.replacementsOut) : null,
      positiveDirection: 'down',
      sparklineKey: 'replacementsOut',
    },
    {
      id: 'policy-tax-renewals',
      label: 'อัปเดตกรมธรรม์ & ภาษี',
      subLabel: `รายการครบกำหนดในงวดรวม ${totalPolicyDue.toLocaleString()} รายการ`,
      unit: 'รายการ',
      icon: '🛡️',
      accent: 'violet',
      periodTotal: sumBy((p) => p.policyRenewals),
      latestValue: latestPt?.policyRenewals ?? 0,
      previousValue: prevPt?.policyRenewals ?? 0,
      deltaPercent: prevPt ? computeDeltaPercent(latestPt.policyRenewals, prevPt.policyRenewals) : null,
      positiveDirection: 'up',
      sparklineKey: 'policyRenewals',
    },
  ]
}

function buildPeriodSummaryLabel(filters: PerformanceQueryFilters, buckets: DateBucketMeta[]): string {
  if (filters.granularity === 'monthly') {
    return `รายเดือน ประจำปี พ.ศ. ${filters.year + 543} (ม.ค. – ธ.ค.)`
  }
  if (buckets.length === 0) return `รายสัปดาห์ (${filters.weeks} สัปดาห์)`
  const first = buckets[0]
  const last = buckets[buckets.length - 1]
  return `รายสัปดาห์ ${buckets.length} สัปดาห์ (${first.startDate} ถึง ${last.endDate})`
}

function buildMockPerformanceReport(filters: PerformanceQueryFilters): PerformanceReportResponse {
  const today = getBangkokTodayParts()
  const buckets =
    filters.granularity === 'monthly'
      ? buildMonthlyBuckets(filters.year)
      : buildWeeklyBuckets(filters.year, filters.weeks)
  const forwardBuckets = buildForward12MonthBuckets()

  const scale = filters.granularity === 'monthly' ? 1 : 0.25
  const companyScale = filters.company === 'GI' ? 0.18 : filters.company === 'EV7' ? 0.82 : 1

  const series: PerformanceTimeSeriesPoint[] = buckets.map((b, idx) => {
    const isFuture = b.startDate > today.dateStr
    const wave = Math.sin((idx + 1) * 0.65) * 0.2 + 1
    const f = scale * companyScale * wave

    const deliveryPlan = Math.round(680 * scale * companyScale + idx * 18 * scale)
    const deliveryNew = isFuture ? 0 : Math.round(420 * f)
    const deliveryUsed = isFuture ? 0 : Math.round(145 * f)
    const deliveryTotal = deliveryNew + deliveryUsed
    const prevDeliveryTotal = Math.round(deliveryTotal * 0.86 + 25 * scale)

    const returnsNormal = isFuture ? 0 : Math.round(95 * f)
    const returnsLineman = isFuture ? 0 : Math.round(68 * f)
    const returnsTotal = returnsNormal + returnsLineman
    const repossessions = isFuture ? 0 : Math.max(1, Math.round(14 * f))

    const repairsReported = isFuture ? 0 : Math.round(210 * f)
    const repairsCompleted = isFuture ? 0 : Math.round(196 * f)
    const repairsHeavy = isFuture ? 0 : Math.round(38 * f)
    const repairsAccident = isFuture ? 0 : Math.round(112 * f)
    const avgRepairDays = isFuture ? 0 : Math.round((8.5 + (idx % 4) * 1.1) * 10) / 10

    return {
      ...b,
      deliveryPlan,
      deliveryTotal,
      deliveryNew,
      deliveryUsed,
      prevDeliveryTotal,
      returnsTotal,
      returnsNormal,
      returnsLineman,
      repossessions,
      netFleetAddition: deliveryTotal - returnsTotal,
      repairsReported,
      repairsCompleted,
      repairsHeavy,
      repairsAccident,
      avgRepairDays,
      prevRepairsCompleted: Math.round(repairsCompleted * 0.88),
      replacementsOut: isFuture ? 0 : Math.round(88 * f),
      replacementsReturned: isFuture ? 0 : Math.round(82 * f),
      policyRenewals: isFuture ? 0 : Math.round(160 * f),
      insuranceExpiring: Math.round(140 * scale * companyScale * wave),
      actExpiring: Math.round(155 * scale * companyScale * wave),
      vehicleTaxExpiring: Math.round(120 * scale * companyScale * wave),
      meterTaxExpiring: Math.round(90 * scale * companyScale * wave),
    }
  })

  return {
    filters,
    filterOptions: {
      years: [today.year + 1, today.year, today.year - 1, today.year - 2],
      companies: [
        { value: 'ALL', label: 'ทุกบริษัท (EV7 + GI)' },
        { value: 'EV7', label: 'EV7' },
        { value: 'GI', label: 'GI' },
      ],
      projects: [
        { value: 'ALL', label: 'ทุกโปรเจกต์' },
        { value: 'EV7', label: 'EV7' },
        { value: 'Line Man', label: 'Line Man' },
        { value: 'Grab', label: 'Grab' },
      ],
      models: [
        { value: 'ALL', label: 'ทุกรุ่นรถยนต์' },
        { value: 'AION ES', label: 'AION ES' },
        { value: 'Y Plus 490 Premium', label: 'Y Plus 490 Premium' },
        { value: 'Y Plus 410 Premium', label: 'Y Plus 410 Premium' },
      ],
    },
    periodSummaryLabel: buildPeriodSummaryLabel(filters, buckets),
    series,
    expiryForecastSeries: forwardBuckets.map((fb, idx) => ({
      key: fb.key,
      shortLabel: fb.shortLabel,
      fullLabel: fb.fullLabel,
      insuranceExpiring: Math.round((180 + ((idx * 37) % 140)) * companyScale),
      actExpiring: Math.round((195 + ((idx * 29) % 130)) * companyScale),
      vehicleTaxExpiring: Math.round((150 + ((idx * 41) % 120)) * companyScale),
      meterTaxExpiring: Math.round((110 + ((idx * 23) % 90)) * companyScale),
    })),
    portfolioSnapshot: {
      totalFleet: Math.round(5420 * companyScale),
      activeOnRoad: Math.round(3540 * companyScale),
      onRentOnRoad: Math.round(3336 * companyScale),
      onRentInMaintenance: Math.round(361 * companyScale),
      availableNew: Math.round(48 * companyScale),
      availableUsed: Math.round(192 * companyScale),
      productionPipeline: Math.round(780 * companyScale),
      inMaintenanceTotal: Math.round(584 * companyScale),
      replacementActive: Math.round(204 * companyScale),
      replacementReady: Math.round(112 * companyScale),
      utilizationRate: 65.3,
    },
    kpis: buildExecutiveKpis(series, filters.granularity),
    garageScorecard: [
      { locationCode: 'AION_GI_SALAYA', locationName: 'Aion ศาลายา', completedCount: 284, pendingCount: 62, heavyCount: 21, avgRepairDays: 7.4 },
      { locationCode: 'EV7_YARD_PRAPADAENG', locationName: 'EV7 Yard พระประแดง', completedCount: 256, pendingCount: 48, heavyCount: 14, avgRepairDays: 5.8 },
      { locationCode: 'GARAGE_88_CAR', locationName: 'อู่ 88 คาร์', completedCount: 198, pendingCount: 54, heavyCount: 29, avgRepairDays: 11.2 },
      { locationCode: 'AION_GI_MINBURI', locationName: 'Aion มีนบุรี', completedCount: 174, pendingCount: 39, heavyCount: 12, avgRepairDays: 8.1 },
      { locationCode: 'GARAGE_PERFECTCAR', locationName: 'อู่ เพอร์เฟคคาร์', completedCount: 142, pendingCount: 44, heavyCount: 25, avgRepairDays: 13.5 },
    ],
    problemBreakdown: [
      { code: 'ACCIDENT', label: 'อุบัติเหตุ', count: 640, sharePercent: 52.5 },
      { code: 'PRODUCT', label: 'ผลิตภัณฑ์ / ตัวรถ', count: 310, sharePercent: 25.4 },
      { code: 'RECONDITION', label: 'ปรับสภาพรถ', count: 165, sharePercent: 13.5 },
      { code: 'SUPPLIER_REPAIR', label: 'งานซ่อมจาก Supplier', count: 105, sharePercent: 8.6 },
    ],
    returnReasonBreakdown: [
      { code: 'LINEMAN_ROTATE', label: 'เวียนคนขับใหม่ (Line Man)', count: 420, sharePercent: 44.2 },
      { code: 'CONTRACT_END', label: 'ยกเลิก / ครบกำหนดสัญญา', count: 265, sharePercent: 27.9 },
      { code: 'RETURN_SWITCH_PROVIDER', label: 'ย้ายค่าย / เปลี่ยนบริษัท', count: 155, sharePercent: 16.3 },
      { code: 'RETURN_REPOSSESSED', label: 'บริษัทดำเนินการยึดคืนรถ', count: 110, sharePercent: 11.6 },
    ],
    compliancePillars: [
      { category: 'INSURANCE', label: 'ประกันภัยภาคสมัครใจ', active: 4680, expiring60: 240, expiring30: 185, expired: 95, missing: 220, coverageRate: 94.2 },
      { category: 'ACT', label: 'พ.ร.บ. คุ้มครองผู้ประสบภัย', active: 4790, expiring60: 210, expiring30: 160, expired: 70, missing: 190, coverageRate: 95.2 },
      { category: 'VEHICLE_TAX', label: 'ภาษีรถยนต์ประจำปี', active: 4520, expiring60: 260, expiring30: 190, expired: 110, missing: 340, coverageRate: 91.7 },
      { category: 'METER_TAX', label: 'ภาษีตรวจมิเตอร์แท็กซี่', active: 3890, expiring60: 195, expiring30: 145, expired: 130, missing: 480, coverageRate: 87.4 },
    ],
    fetchedAt: new Date().toISOString(),
    mockMode: true,
  }
}

interface BucketRowCount {
  bucketKey: string
  cnt: number
}

export async function getPerformanceDbPool() {
  try {
    return await getMSSQLPool()
  } catch {
    return await getMSSQLReadOnlyPool()
  }
}

export async function getPerformanceReportData(
  filters: PerformanceQueryFilters
): Promise<PerformanceReportResponse> {
  if (env.MOCK_MODE) {
    return buildMockPerformanceReport(filters)
  }

  const pool = await getPerformanceDbPool()
  if (!pool) {
    return buildMockPerformanceReport(filters)
  }

  const today = getBangkokTodayParts()
  const buckets =
    filters.granularity === 'monthly'
      ? buildMonthlyBuckets(filters.year)
      : buildWeeklyBuckets(filters.year, filters.weeks)
  const forwardBuckets = buildForward12MonthBuckets()

  const rangeStartStr = `${buckets[0].startDate} 00:00:00`
  const rangeEndStr = `${buckets[buckets.length - 1].endDate} 23:59:59`

  const prevYear = filters.year - 1
  const prevYearStartStr = `${prevYear}-01-01 00:00:00`
  const prevYearEndStr = `${prevYear}-12-31 23:59:59`

  const forwardStartStr = `${forwardBuckets[0].startDate} 00:00:00`
  const forwardEndStr = `${forwardBuckets[forwardBuckets.length - 1].endDate} 23:59:59`

  const bucketMap = new Map<string, PerformanceTimeSeriesPoint>()
  for (const b of buckets) {
    bucketMap.set(b.key, createEmptySeriesPoint(b))
  }

  const makeRangeRequest = (alias?: string) => {
    const req = pool.request()
    req.input('startDate', sql.VarChar(19), rangeStartStr)
    req.input('endDate', sql.VarChar(19), rangeEndStr)
    const invWhere = alias ? bindInventoryFilters(req, alias, filters) : ''
    return { req, invWhere }
  }

  // 1. Dynamic Filter Options
  const filterMetaPromise = (async (): Promise<PerformanceFilterOptions> => {
    const [yearsRes, projRes, modelRes] = await Promise.all([
      pool.request().query(`
        SELECT DISTINCT yr FROM (
          SELECT YEAR(PlanDate) AS yr FROM dbo.EV_DeliveryPlan WHERE PlanDate IS NOT NULL
          UNION
          SELECT YEAR(ReleaseDate) AS yr FROM dbo.View_AccumarateReleaseCar WHERE ReleaseDate IS NOT NULL
          UNION
          SELECT YEAR(ReportDate) AS yr FROM dbo.EV_MaintenanceItem WHERE ReportDate IS NOT NULL
        ) t
        WHERE yr BETWEEN 2022 AND ${today.year + 2}
        ORDER BY yr DESC
      `),
      pool.request().query(`
        SELECT DISTINCT LTRIM(RTRIM(ProjectType)) AS val
        FROM dbo.EV_InventoryItem
        WHERE IsActive = 1 AND ProjectType IS NOT NULL AND LTRIM(RTRIM(ProjectType)) <> ''
        ORDER BY val ASC
      `),
      pool.request().query(`
        SELECT DISTINCT LTRIM(RTRIM(Model)) AS val
        FROM dbo.EV_InventoryItem
        WHERE IsActive = 1 AND Model IS NOT NULL AND LTRIM(RTRIM(Model)) <> ''
        ORDER BY val ASC
      `),
    ])

    const yearSet = new Set<number>([today.year])
    for (const r of yearsRes.recordset as Array<{ yr: number }>) {
      if (r.yr) yearSet.add(Number(r.yr))
    }

    return {
      years: Array.from(yearSet).sort((a, b) => b - a),
      companies: [
        { value: 'ALL', label: 'ทุกบริษัท (EV7 + GI)' },
        { value: 'EV7', label: 'EV7' },
        { value: 'GI', label: 'GI' },
      ],
      projects: [
        { value: 'ALL', label: 'ทุกโปรเจกต์' },
        ...(projRes.recordset as Array<{ val: string }>).map((r) => ({ value: r.val, label: r.val })),
      ],
      models: [
        { value: 'ALL', label: 'ทุกรุ่นรถยนต์' },
        ...(modelRes.recordset as Array<{ val: string }>).map((r) => ({ value: r.val, label: r.val })),
      ],
    }
  })()

  // 2. Delivery Plan
  const deliveryPlanPromise = (async () => {
    if (filters.company === 'GI') return [] as BucketRowCount[]
    const req = pool.request()
    req.input('startDate', sql.VarChar(19), rangeStartStr)
    req.input('endDate', sql.VarChar(19), rangeEndStr)

    let projClause = ''
    if (filters.project && filters.project !== 'ALL') {
      req.input('projPlan', sql.NVarChar(100), filters.project)
      projClause = ` AND LTRIM(RTRIM(ISNULL(ProjectType, ''))) = @projPlan`
    }

    let sumExpr = `ISNULL(ES_Count, 0) + ISNULL(Y490_Count, 0) + ISNULL(Y410_Count, 0)`
    if (filters.model && filters.model !== 'ALL') {
      const mUpper = filters.model.toUpperCase()
      if (mUpper.includes('ES')) sumExpr = `ISNULL(ES_Count, 0)`
      else if (mUpper.includes('490')) sumExpr = `ISNULL(Y490_Count, 0)`
      else if (mUpper.includes('410')) sumExpr = `ISNULL(Y410_Count, 0)`
    }

    const bucketCol = sqlBucketExpr('PlanDate', filters.granularity)
    const res = await req.query(`
      SELECT ${bucketCol} AS bucketKey, SUM(${sumExpr}) AS cnt
      FROM dbo.EV_DeliveryPlan
      WHERE PlanDate >= @startDate AND PlanDate <= @endDate ${projClause}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as BucketRowCount[]
  })()

  // 3. Actual Deliveries + YoY
  const deliveryActualPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('r.ReleaseDate', filters.granularity)
    const res = await req.query(`
      SELECT
        ${bucketCol} AS bucketKey,
        SUM(CASE WHEN r.RentType = 'ONRENT_USE' THEN 0 ELSE 1 END) AS newCnt,
        SUM(CASE WHEN r.RentType = 'ONRENT_USE' THEN 1 ELSE 0 END) AS usedCnt,
        COUNT(*) AS totalCnt
      FROM dbo.View_AccumarateReleaseCar r
      LEFT JOIN dbo.EV_InventoryItem i ON r.InventoryItemID = i.InventoryItemID
      WHERE r.IsActive = 1
        AND r.ReleaseDate IS NOT NULL
        AND r.ReleaseDate >= @startDate AND r.ReleaseDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as Array<{ bucketKey: string; newCnt: number; usedCnt: number; totalCnt: number }>
  })()

  const prevYearDeliveryPromise = (async () => {
    if (filters.granularity !== 'monthly') return [] as Array<{ monthNum: number; cnt: number }>
    const req = pool.request()
    req.input('prevStart', sql.VarChar(19), prevYearStartStr)
    req.input('prevEnd', sql.VarChar(19), prevYearEndStr)
    const invWhere = bindInventoryFilters(req, 'i', filters)
    const res = await req.query(`
      SELECT MONTH(r.ReleaseDate) AS monthNum, COUNT(*) AS cnt
      FROM dbo.View_AccumarateReleaseCar r
      LEFT JOIN dbo.EV_InventoryItem i ON r.InventoryItemID = i.InventoryItemID
      WHERE r.IsActive = 1
        AND r.ReleaseDate IS NOT NULL
        AND r.ReleaseDate >= @prevStart AND r.ReleaseDate <= @prevEnd
        ${invWhere}
      GROUP BY MONTH(r.ReleaseDate)
    `)
    return res.recordset as Array<{ monthNum: number; cnt: number }>
  })()

  // 4. Returns & Repossession
  const returnsPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('v.ReturnDate', filters.granularity)
    const res = await req.query(`
      SELECT
        ${bucketCol} AS bucketKey,
        SUM(CASE WHEN v.ReturnType = N'รถเวียนคืน Lineman' THEN 1 ELSE 0 END) AS linemanCnt,
        SUM(CASE WHEN ISNULL(v.ReturnType, '') <> N'รถเวียนคืน Lineman' THEN 1 ELSE 0 END) AS normalCnt,
        COUNT(*) AS totalCnt
      FROM dbo.View_AccumarateReturnItem v
      OUTER APPLY (
        SELECT TOP 1 Status, StatusType, ProjectType, Model, Company
        FROM dbo.EV_InventoryItem inv
        WHERE inv.VinNo = v.VinNo AND inv.IsActive = 1
      ) i
      WHERE v.ReturnIsActive = 1
        AND v.ReturnDate IS NOT NULL
        AND v.ReturnDate >= @startDate AND v.ReturnDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as Array<{ bucketKey: string; linemanCnt: number; normalCnt: number; totalCnt: number }>
  })()

  const returnReasonsPromise = (async (): Promise<CategoryBreakdownItem[]> => {
    const { req, invWhere } = makeRangeRequest('i')
    const res = await req.query(`
      WITH RankedInsp AS (
        SELECT
          ReturnItemID,
          VinNo,
          ReturnReason,
          ROW_NUMBER() OVER (PARTITION BY COALESCE(ReturnItemID, 0), VinNo ORDER BY InspectionDate DESC, InspectionID DESC) AS rn
        FROM dbo.EV_Inspection
        WHERE IsActive = 1
      )
      SELECT TOP 6
        COALESCE(
          NULLIF(LTRIM(RTRIM(v.ReturnReasonName)), ''),
          rs.DescriptionStatus,
          rs.StatusName,
          CASE WHEN v.ReturnType = N'รถเวียนคืน Lineman' OR v.RemarkForReturnCar LIKE '%Auto-return%' THEN N'เวียนคนขับใหม่ (Line Man)' ELSE NULL END,
          N'ไม่ระบุเหตุผล'
        ) AS label,
        COUNT(*) AS cnt
      FROM dbo.View_AccumarateReturnItem v
      LEFT JOIN RankedInsp insp
        ON (v.ReturnItemID = insp.ReturnItemID OR (insp.ReturnItemID IS NULL AND v.VinNo = insp.VinNo))
        AND insp.rn = 1
      LEFT JOIN dbo.EV_MsSubStatus rs ON insp.ReturnReason = rs.StatusCode
      OUTER APPLY (
        SELECT TOP 1 Status, StatusType, ProjectType, Model, Company
        FROM dbo.EV_InventoryItem inv
        WHERE inv.VinNo = v.VinNo AND inv.IsActive = 1
      ) i
      WHERE v.ReturnIsActive = 1
        AND v.ReturnDate >= @startDate AND v.ReturnDate <= @endDate
        ${invWhere}
      GROUP BY COALESCE(
        NULLIF(LTRIM(RTRIM(v.ReturnReasonName)), ''),
        rs.DescriptionStatus,
        rs.StatusName,
        CASE WHEN v.ReturnType = N'รถเวียนคืน Lineman' OR v.RemarkForReturnCar LIKE '%Auto-return%' THEN N'เวียนคนขับใหม่ (Line Man)' ELSE NULL END,
        N'ไม่ระบุเหตุผล'
      )
      ORDER BY cnt DESC
    `)

    const rows = res.recordset as Array<{ label: string; cnt: number }>
    const sum = rows.reduce((acc, r) => acc + Number(r.cnt || 0), 0)
    return rows.map((r, idx) => ({
      code: `RET_${idx}`,
      label: r.label,
      count: Number(r.cnt || 0),
      sharePercent: sum > 0 ? Math.round((Number(r.cnt || 0) / sum) * 1000) / 10 : 0,
    }))
  })()

  const repossessPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('r.RepossessDate', filters.granularity)
    const res = await req.query(`
      SELECT ${bucketCol} AS bucketKey, COUNT(*) AS cnt
      FROM dbo.EV_VehicleRepossess r
      LEFT JOIN dbo.EV_InventoryItem i ON r.VinNo = i.VinNo AND i.IsActive = 1
      WHERE r.IsActive = 1
        AND r.RepossessDate IS NOT NULL
        AND r.RepossessDate >= @startDate AND r.RepossessDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as BucketRowCount[]
  })()

  // 5. Maintenance, Garage Scorecard, Problem Breakdown & Replacement
  const repairsReportedPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('m.ReportDate', filters.granularity)
    const res = await req.query(`
      SELECT
        ${bucketCol} AS bucketKey,
        COUNT(*) AS reportedCnt,
        SUM(CASE WHEN m.CarCaseCode IN ('DAMAGE_HEAVY', 'DAMAGE_TOTAL') THEN 1 ELSE 0 END) AS heavyCnt,
        SUM(CASE WHEN m.ProblemTypeCode = 'ACCIDENT' THEN 1 ELSE 0 END) AS accidentCnt
      FROM dbo.EV_MaintenanceItem m
      LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      WHERE (m.IsActive = 1 OR m.MaintenanceFinishDate IS NOT NULL)
        AND m.ReportDate IS NOT NULL
        AND m.ReportDate >= @startDate AND m.ReportDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as Array<{
      bucketKey: string
      reportedCnt: number
      heavyCnt: number
      accidentCnt: number
    }>
  })()

  const repairsCompletedPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const finishExpr = `COALESCE(m.MaintenanceFinishDate, m.MaintenanceReturnDate)`
    const bucketCol = sqlBucketExpr(finishExpr, filters.granularity)
    const res = await req.query(`
      SELECT
        ${bucketCol} AS bucketKey,
        COUNT(*) AS completedCnt,
        AVG(CAST(
          CASE
            WHEN COALESCE(m.MaintenanceStartDate, m.ReportDate) IS NOT NULL
              AND DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), ${finishExpr}) BETWEEN 0 AND 365
            THEN DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), ${finishExpr})
            ELSE NULL
          END AS FLOAT
        )) AS avgDays
      FROM dbo.EV_MaintenanceItem m
      LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      WHERE ${finishExpr} IS NOT NULL
        AND ${finishExpr} >= @startDate AND ${finishExpr} <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as Array<{ bucketKey: string; completedCnt: number; avgDays: number | null }>
  })()

  const prevYearRepairsPromise = (async () => {
    if (filters.granularity !== 'monthly') return [] as Array<{ monthNum: number; cnt: number }>
    const req = pool.request()
    req.input('prevStart', sql.VarChar(19), prevYearStartStr)
    req.input('prevEnd', sql.VarChar(19), prevYearEndStr)
    const invWhere = bindInventoryFilters(req, 'i', filters)
    const finishExpr = `COALESCE(m.MaintenanceFinishDate, m.MaintenanceReturnDate)`
    const res = await req.query(`
      SELECT MONTH(${finishExpr}) AS monthNum, COUNT(*) AS cnt
      FROM dbo.EV_MaintenanceItem m
      LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      WHERE ${finishExpr} IS NOT NULL
        AND ${finishExpr} >= @prevStart AND ${finishExpr} <= @prevEnd
        ${invWhere}
      GROUP BY MONTH(${finishExpr})
    `)
    return res.recordset as Array<{ monthNum: number; cnt: number }>
  })()

  const garageScorecardPromise = (async (): Promise<GaragePerformanceRow[]> => {
    const { req, invWhere } = makeRangeRequest('i')
    const finishExpr = `COALESCE(m.MaintenanceFinishDate, m.MaintenanceReturnDate)`
    const res = await req.query(`
      SELECT TOP 10
        ISNULL(NULLIF(LTRIM(RTRIM(m.ServiceLocationCode)), ''), 'UNSPECIFIED') AS locationCode,
        COALESCE(locSub.StatusName, NULLIF(LTRIM(RTRIM(m.ServiceLocationCode)), ''), N'ไม่ระบุอู่/ศูนย์บริการ') AS locationName,
        SUM(CASE WHEN ${finishExpr} >= @startDate AND ${finishExpr} <= @endDate THEN 1 ELSE 0 END) AS completedCount,
        SUM(CASE WHEN m.IsActive = 1 AND i.Status = 'MAINTENANCE' AND m.CarStatusCode IN ('IN_MAINTENANCE', 'WAITING_FOR_MAINTENANCE') THEN 1 ELSE 0 END) AS pendingCount,
        SUM(CASE WHEN (${finishExpr} >= @startDate AND ${finishExpr} <= @endDate OR (m.IsActive = 1 AND m.CarStatusCode IN ('IN_MAINTENANCE', 'WAITING_FOR_MAINTENANCE'))) AND m.CarCaseCode IN ('DAMAGE_HEAVY', 'DAMAGE_TOTAL') THEN 1 ELSE 0 END) AS heavyCount,
        AVG(CAST(
          CASE
            WHEN ${finishExpr} >= @startDate AND ${finishExpr} <= @endDate
              AND COALESCE(m.MaintenanceStartDate, m.ReportDate) IS NOT NULL
              AND DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), ${finishExpr}) BETWEEN 0 AND 365
            THEN DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), ${finishExpr})
            ELSE NULL
          END AS FLOAT
        )) AS avgRepairDays
      FROM dbo.EV_MaintenanceItem m
      LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      LEFT JOIN dbo.EV_MsSubStatus locSub
        ON LTRIM(RTRIM(m.ServiceLocationCode)) = locSub.StatusCode
        AND locSub.Type = 'LOCATION'
        AND locSub.IsActive = 1
      WHERE 1 = 1 ${invWhere}
      GROUP BY
        ISNULL(NULLIF(LTRIM(RTRIM(m.ServiceLocationCode)), ''), 'UNSPECIFIED'),
        COALESCE(locSub.StatusName, NULLIF(LTRIM(RTRIM(m.ServiceLocationCode)), ''), N'ไม่ระบุอู่/ศูนย์บริการ')
      HAVING SUM(CASE WHEN ${finishExpr} >= @startDate AND ${finishExpr} <= @endDate THEN 1 ELSE 0 END) > 0
          OR SUM(CASE WHEN m.IsActive = 1 AND i.Status = 'MAINTENANCE' AND m.CarStatusCode IN ('IN_MAINTENANCE', 'WAITING_FOR_MAINTENANCE') THEN 1 ELSE 0 END) > 0
      ORDER BY completedCount DESC, pendingCount DESC
    `)

    return (res.recordset as Array<{
      locationCode: string
      locationName: string
      completedCount: number
      pendingCount: number
      heavyCount: number
      avgRepairDays: number | null
    }>).map((r) => ({
      locationCode: r.locationCode,
      locationName: r.locationName,
      completedCount: Number(r.completedCount || 0),
      pendingCount: Number(r.pendingCount || 0),
      heavyCount: Number(r.heavyCount || 0),
      avgRepairDays: r.avgRepairDays != null ? Math.round(Number(r.avgRepairDays) * 10) / 10 : null,
    }))
  })()

  const problemBreakdownPromise = (async (): Promise<CategoryBreakdownItem[]> => {
    const { req, invWhere } = makeRangeRequest('i')
    const res = await req.query(`
      SELECT
        ISNULL(NULLIF(LTRIM(RTRIM(m.ProblemTypeCode)), ''), 'UNSPECIFIED') AS code,
        COALESCE(probSub.StatusName, NULLIF(LTRIM(RTRIM(m.ProblemTypeCode)), ''), N'ไม่ระบุประเภท') AS label,
        COUNT(*) AS cnt
      FROM dbo.EV_MaintenanceItem m
      LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      LEFT JOIN dbo.EV_MsSubStatus probSub
        ON LTRIM(RTRIM(m.ProblemTypeCode)) = probSub.StatusCode
        AND probSub.Type = 'MAINTENANCE_PROBLEM_TYPE'
        AND probSub.IsActive = 1
      WHERE (m.IsActive = 1 OR m.MaintenanceFinishDate IS NOT NULL)
        AND m.ReportDate >= @startDate AND m.ReportDate <= @endDate
        ${invWhere}
      GROUP BY
        ISNULL(NULLIF(LTRIM(RTRIM(m.ProblemTypeCode)), ''), 'UNSPECIFIED'),
        COALESCE(probSub.StatusName, NULLIF(LTRIM(RTRIM(m.ProblemTypeCode)), ''), N'ไม่ระบุประเภท')
      ORDER BY cnt DESC
    `)
    const rows = res.recordset as Array<{ code: string; label: string; cnt: number }>
    const sum = rows.reduce((acc, r) => acc + Number(r.cnt || 0), 0)
    return rows.map((r) => ({
      code: r.code,
      label: r.label,
      count: Number(r.cnt || 0),
      sharePercent: sum > 0 ? Math.round((Number(r.cnt || 0) / sum) * 1000) / 10 : 0,
    }))
  })()

  const replacementsOutPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('r.ReplacementStartDate', filters.granularity)
    const res = await req.query(`
      SELECT ${bucketCol} AS bucketKey, COUNT(*) AS cnt
      FROM dbo.EV_ReplacementItem r
      LEFT JOIN dbo.EV_InventoryItem i ON r.VinNo = i.VinNo AND i.IsActive = 1
      WHERE r.IsActive = 1
        AND r.ReplacementStartDate IS NOT NULL
        AND r.ReplacementStartDate >= @startDate AND r.ReplacementStartDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as BucketRowCount[]
  })()

  const replacementsReturnedPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('r.ReplacementReturnDate', filters.granularity)
    const res = await req.query(`
      SELECT ${bucketCol} AS bucketKey, COUNT(*) AS cnt
      FROM dbo.EV_ReplacementItem r
      LEFT JOIN dbo.EV_InventoryItem i ON r.VinNo = i.VinNo AND i.IsActive = 1
      WHERE r.ReplacementReturnDate IS NOT NULL
        AND r.ReplacementReturnDate >= @startDate AND r.ReplacementReturnDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as BucketRowCount[]
  })()

  // 6. Policy Renewals, Period Expiring Breakdown, Forward 12-Month Forecast & Live Compliance
  const policyRenewalsPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const bucketCol = sqlBucketExpr('pl.CreateDate', filters.granularity)
    const res = await req.query(`
      SELECT ${bucketCol} AS bucketKey, COUNT(*) AS cnt
      FROM dbo.EV_PolicyLog pl
      LEFT JOIN dbo.EV_InventoryItem i ON pl.VinNo = i.VinNo AND i.IsActive = 1
      WHERE pl.IsActive = 1
        AND pl.CreateDate IS NOT NULL
        AND pl.CreateDate >= @startDate AND pl.CreateDate <= @endDate
        ${invWhere}
      GROUP BY ${bucketCol}
    `)
    return res.recordset as BucketRowCount[]
  })()

  const periodExpiringPromise = (async () => {
    const { req, invWhere } = makeRangeRequest('i')
    const insB = sqlBucketExpr('p.InsuranceEndDate', filters.granularity)
    const actB = sqlBucketExpr('p.ActEndDate', filters.granularity)
    const taxB = sqlBucketExpr('p.VehicleTaxEndDate', filters.granularity)
    const metB = sqlBucketExpr('p.MeterTaxEndDate', filters.granularity)

    const res = await req.query(`
      SELECT
        bucketKey,
        SUM(insCnt) AS insuranceExpiring,
        SUM(actCnt) AS actExpiring,
        SUM(taxCnt) AS vehicleTaxExpiring,
        SUM(meterCnt) AS meterTaxExpiring
      FROM (
        SELECT ${insB} AS bucketKey, COUNT(*) AS insCnt, 0 AS actCnt, 0 AS taxCnt, 0 AS meterCnt
        FROM dbo.EV_Policy p
        JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
        WHERE p.IsActive = 1 AND p.InsuranceEndDate >= @startDate AND p.InsuranceEndDate <= @endDate ${invWhere}
        GROUP BY ${insB}
        UNION ALL
        SELECT ${actB} AS bucketKey, 0, COUNT(*), 0, 0
        FROM dbo.EV_Policy p
        JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
        WHERE p.IsActive = 1 AND p.ActEndDate >= @startDate AND p.ActEndDate <= @endDate ${invWhere}
        GROUP BY ${actB}
        UNION ALL
        SELECT ${taxB} AS bucketKey, 0, 0, COUNT(*), 0
        FROM dbo.EV_Policy p
        JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
        WHERE p.IsActive = 1 AND p.VehicleTaxEndDate >= @startDate AND p.VehicleTaxEndDate <= @endDate ${invWhere}
        GROUP BY ${taxB}
        UNION ALL
        SELECT ${metB} AS bucketKey, 0, 0, 0, COUNT(*)
        FROM dbo.EV_Policy p
        JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
        WHERE p.IsActive = 1 AND p.MeterTaxEndDate >= @startDate AND p.MeterTaxEndDate <= @endDate ${invWhere}
        GROUP BY ${metB}
      ) u
      GROUP BY bucketKey
    `)

    return res.recordset as Array<{
      bucketKey: string
      insuranceExpiring: number
      actExpiring: number
      vehicleTaxExpiring: number
      meterTaxExpiring: number
    }>
  })()

  const complianceAndForecastPromise = (async () => {
    const req = pool.request()
    req.input('todayStr', sql.VarChar(10), today.dateStr)
    req.input('fwdStart', sql.VarChar(19), forwardStartStr)
    req.input('fwdEnd', sql.VarChar(19), forwardEndStr)
    const invWhere = bindInventoryFilters(req, 'i', filters)

    const [summaryRes, forecastRes] = await Promise.all([
      req.query(`
        SELECT
          COUNT(*) AS totalVehicles,
          SUM(CASE WHEN p.InsuranceEndDate IS NULL THEN 1 ELSE 0 END) AS insMissing,
          SUM(CASE WHEN p.InsuranceEndDate < CAST(@todayStr AS DATE) THEN 1 ELSE 0 END) AS insExpired,
          SUM(CASE WHEN p.InsuranceEndDate >= CAST(@todayStr AS DATE) AND DATEDIFF(day, CAST(@todayStr AS DATE), p.InsuranceEndDate) <= 30 THEN 1 ELSE 0 END) AS insExp30,
          SUM(CASE WHEN DATEDIFF(day, CAST(@todayStr AS DATE), p.InsuranceEndDate) BETWEEN 31 AND 60 THEN 1 ELSE 0 END) AS insExp60,

          SUM(CASE WHEN p.ActEndDate IS NULL THEN 1 ELSE 0 END) AS actMissing,
          SUM(CASE WHEN p.ActEndDate < CAST(@todayStr AS DATE) THEN 1 ELSE 0 END) AS actExpired,
          SUM(CASE WHEN p.ActEndDate >= CAST(@todayStr AS DATE) AND DATEDIFF(day, CAST(@todayStr AS DATE), p.ActEndDate) <= 30 THEN 1 ELSE 0 END) AS actExp30,
          SUM(CASE WHEN DATEDIFF(day, CAST(@todayStr AS DATE), p.ActEndDate) BETWEEN 31 AND 60 THEN 1 ELSE 0 END) AS actExp60,

          SUM(CASE WHEN p.VehicleTaxEndDate IS NULL THEN 1 ELSE 0 END) AS taxMissing,
          SUM(CASE WHEN p.VehicleTaxEndDate < CAST(@todayStr AS DATE) THEN 1 ELSE 0 END) AS taxExpired,
          SUM(CASE WHEN p.VehicleTaxEndDate >= CAST(@todayStr AS DATE) AND DATEDIFF(day, CAST(@todayStr AS DATE), p.VehicleTaxEndDate) <= 30 THEN 1 ELSE 0 END) AS taxExp30,
          SUM(CASE WHEN DATEDIFF(day, CAST(@todayStr AS DATE), p.VehicleTaxEndDate) BETWEEN 31 AND 60 THEN 1 ELSE 0 END) AS taxExp60,

          SUM(CASE WHEN p.MeterTaxEndDate IS NULL THEN 1 ELSE 0 END) AS meterMissing,
          SUM(CASE WHEN p.MeterTaxEndDate < CAST(@todayStr AS DATE) THEN 1 ELSE 0 END) AS meterExpired,
          SUM(CASE WHEN p.MeterTaxEndDate >= CAST(@todayStr AS DATE) AND DATEDIFF(day, CAST(@todayStr AS DATE), p.MeterTaxEndDate) <= 30 THEN 1 ELSE 0 END) AS meterExp30,
          SUM(CASE WHEN DATEDIFF(day, CAST(@todayStr AS DATE), p.MeterTaxEndDate) BETWEEN 31 AND 60 THEN 1 ELSE 0 END) AS meterExp60
        FROM dbo.EV_InventoryItem i
        LEFT JOIN dbo.EV_Policy p ON i.VinNo = p.VinNo AND p.IsActive = 1
        WHERE i.IsActive = 1 ${invWhere}
      `),
      req.query(`
        SELECT
          ym,
          SUM(insCnt) AS insuranceExpiring,
          SUM(actCnt) AS actExpiring,
          SUM(taxCnt) AS vehicleTaxExpiring,
          SUM(meterCnt) AS meterTaxExpiring
        FROM (
          SELECT CONVERT(VARCHAR(7), p.InsuranceEndDate, 23) AS ym, COUNT(*) AS insCnt, 0 AS actCnt, 0 AS taxCnt, 0 AS meterCnt
          FROM dbo.EV_Policy p
          JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
          WHERE p.IsActive = 1 AND p.InsuranceEndDate >= @fwdStart AND p.InsuranceEndDate <= @fwdEnd ${invWhere}
          GROUP BY CONVERT(VARCHAR(7), p.InsuranceEndDate, 23)
          UNION ALL
          SELECT CONVERT(VARCHAR(7), p.ActEndDate, 23) AS ym, 0, COUNT(*), 0, 0
          FROM dbo.EV_Policy p
          JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
          WHERE p.IsActive = 1 AND p.ActEndDate >= @fwdStart AND p.ActEndDate <= @fwdEnd ${invWhere}
          GROUP BY CONVERT(VARCHAR(7), p.ActEndDate, 23)
          UNION ALL
          SELECT CONVERT(VARCHAR(7), p.VehicleTaxEndDate, 23) AS ym, 0, 0, COUNT(*), 0
          FROM dbo.EV_Policy p
          JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
          WHERE p.IsActive = 1 AND p.VehicleTaxEndDate >= @fwdStart AND p.VehicleTaxEndDate <= @fwdEnd ${invWhere}
          GROUP BY CONVERT(VARCHAR(7), p.VehicleTaxEndDate, 23)
          UNION ALL
          SELECT CONVERT(VARCHAR(7), p.MeterTaxEndDate, 23) AS ym, 0, 0, 0, COUNT(*)
          FROM dbo.EV_Policy p
          JOIN dbo.EV_InventoryItem i ON p.VinNo = i.VinNo AND i.IsActive = 1
          WHERE p.IsActive = 1 AND p.MeterTaxEndDate >= @fwdStart AND p.MeterTaxEndDate <= @fwdEnd ${invWhere}
          GROUP BY CONVERT(VARCHAR(7), p.MeterTaxEndDate, 23)
        ) u
        GROUP BY ym
      `),
    ])

    const row = (summaryRes.recordset[0] || {}) as Record<string, number>
    const total = Number(row.totalVehicles || 0)

    const makePillar = (
      category: CompliancePillarStat['category'],
      label: string,
      missing: number,
      expired: number,
      exp30: number,
      exp60: number
    ): CompliancePillarStat => {
      const validTotal = Math.max(0, total - missing - expired)
      const active = Math.max(0, validTotal - exp30 - exp60)
      return {
        category,
        label,
        active,
        expiring60: exp60,
        expiring30: exp30,
        expired,
        missing,
        coverageRate: total > 0 ? Math.round((validTotal / total) * 1000) / 10 : 0,
      }
    }

    const pillars: CompliancePillarStat[] = [
      makePillar('INSURANCE', 'ประกันภัยภาคสมัครใจ', Number(row.insMissing || 0), Number(row.insExpired || 0), Number(row.insExp30 || 0), Number(row.insExp60 || 0)),
      makePillar('ACT', 'พ.ร.บ. คุ้มครองผู้ประสบภัย', Number(row.actMissing || 0), Number(row.actExpired || 0), Number(row.actExp30 || 0), Number(row.actExp60 || 0)),
      makePillar('VEHICLE_TAX', 'ภาษีรถยนต์ประจำปี', Number(row.taxMissing || 0), Number(row.taxExpired || 0), Number(row.taxExp30 || 0), Number(row.taxExp60 || 0)),
      makePillar('METER_TAX', 'ภาษีตรวจมิเตอร์แท็กซี่', Number(row.meterMissing || 0), Number(row.meterExpired || 0), Number(row.meterExp30 || 0), Number(row.meterExp60 || 0)),
    ]

    const forecastMap = new Map<
      string,
      { insuranceExpiring: number; actExpiring: number; vehicleTaxExpiring: number; meterTaxExpiring: number }
    >()
    for (const fRow of forecastRes.recordset as Array<{
      ym: string
      insuranceExpiring: number
      actExpiring: number
      vehicleTaxExpiring: number
      meterTaxExpiring: number
    }>) {
      forecastMap.set(fRow.ym, {
        insuranceExpiring: Number(fRow.insuranceExpiring || 0),
        actExpiring: Number(fRow.actExpiring || 0),
        vehicleTaxExpiring: Number(fRow.vehicleTaxExpiring || 0),
        meterTaxExpiring: Number(fRow.meterTaxExpiring || 0),
      })
    }

    return { pillars, forecastMap }
  })()

  // 7. Live Portfolio Snapshot
  const portfolioSnapshotPromise = (async (): Promise<PortfolioLiveSnapshot> => {
    const req = pool.request()
    const invWhere = bindInventoryFilters(req, 'i', filters)

    const res = await req.query(`
      SELECT
        v.TopGroup,
        v.SubGroup,
        v.LeafNode,
        v.VehicleStatus,
        v.VehicleStatusType,
        COUNT(*) AS cnt
      FROM dbo.View_VehicleStatusHierarchy v
      JOIN dbo.EV_InventoryItem i ON v.VinNo = i.VinNo AND i.IsActive = 1
      WHERE 1 = 1 ${invWhere}
      GROUP BY v.TopGroup, v.SubGroup, v.LeafNode, v.VehicleStatus, v.VehicleStatusType
    `)

    let totalFleet = 0
    let onRentOnRoad = 0
    let onRentInMaintenance = 0
    let availableNew = 0
    let availableUsed = 0
    let productionPipeline = 0
    let inMaintenanceTotal = 0
    let replacementActive = 0
    let replacementReady = 0

    for (const r of res.recordset as Array<{
      TopGroup: string
      SubGroup: string
      LeafNode: string | null
      VehicleStatus: string | null
      VehicleStatusType: string | null
      cnt: number
    }>) {
      const c = Number(r.cnt || 0)
      totalFleet += c

      if (r.TopGroup === 'ให้เช่า') {
        if (r.SubGroup === 'ปล่อยเช่า') onRentOnRoad += c
        else if (r.SubGroup === 'เข้าซ่อม') {
          onRentInMaintenance += c
          inMaintenanceTotal += c
        }
      } else if (r.TopGroup === 'รถใหม่') {
        if (r.SubGroup === 'Ready') availableNew += c
        else if (r.SubGroup === 'Defect') inMaintenanceTotal += c
        else productionPipeline += c
      } else if (r.TopGroup === 'รถใช้งานแล้ว') {
        if (r.SubGroup === 'Ready') availableUsed += c
        else if (r.SubGroup === 'Recondition/Maintenance') inMaintenanceTotal += c
        else if (r.SubGroup === 'Replacement') {
          const isMaint =
            r.LeafNode === 'เข้าซ่อม' ||
            r.VehicleStatus === 'MAINTENANCE' ||
            (r.VehicleStatusType || '').includes('MAINTENANCE')
          if (isMaint) inMaintenanceTotal += c
          else if (r.LeafNode === 'ถูกใช้งาน') replacementActive += c
          else replacementReady += c
        }
      } else if (r.TopGroup === 'อื่นๆ' && r.SubGroup === 'WAITING_FOR_GR') {
        productionPipeline += c
      }
    }

    const activeOnRoad = onRentOnRoad + replacementActive
    const utilizationRate = totalFleet > 0 ? Math.round((activeOnRoad / totalFleet) * 1000) / 10 : 0

    return {
      totalFleet,
      activeOnRoad,
      onRentOnRoad,
      onRentInMaintenance,
      availableNew,
      availableUsed,
      productionPipeline,
      inMaintenanceTotal,
      replacementActive,
      replacementReady,
      utilizationRate,
    }
  })()

  const [
    filterMetaRes,
    deliveryPlanRes,
    deliveryActualRes,
    prevYearDeliveryRes,
    returnsRes,
    returnReasonsRes,
    repossessRes,
    repairsReportedRes,
    repairsCompletedRes,
    prevYearRepairsRes,
    garageScorecardRes,
    problemBreakdownRes,
    replacementsOutRes,
    replacementsReturnedRes,
    policyRenewalsRes,
    periodExpiringRes,
    complianceAndForecastRes,
    portfolioSnapshotRes,
  ] = await Promise.allSettled([
    filterMetaPromise,
    deliveryPlanPromise,
    deliveryActualPromise,
    prevYearDeliveryPromise,
    returnsPromise,
    returnReasonsPromise,
    repossessPromise,
    repairsReportedPromise,
    repairsCompletedPromise,
    prevYearRepairsPromise,
    garageScorecardPromise,
    problemBreakdownPromise,
    replacementsOutPromise,
    replacementsReturnedPromise,
    policyRenewalsPromise,
    periodExpiringPromise,
    complianceAndForecastPromise,
    portfolioSnapshotPromise,
  ])

  const unwrap = <T>(res: PromiseSettledResult<T>, fallback: T, tag: string): T => {
    if (res.status === 'fulfilled') return res.value
    console.warn(`[Performance API] ${tag} query warning:`, res.reason)
    return fallback
  }

  for (const r of unwrap(deliveryPlanRes, [], 'deliveryPlan')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) pt.deliveryPlan = Number(r.cnt || 0)
  }

  for (const r of unwrap(deliveryActualRes, [], 'deliveryActual')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) {
      pt.deliveryNew = Number(r.newCnt || 0)
      pt.deliveryUsed = Number(r.usedCnt || 0)
      pt.deliveryTotal = Number(r.totalCnt || 0)
    }
  }

  for (const r of unwrap(prevYearDeliveryRes, [], 'prevYearDelivery')) {
    const key = `${filters.year}-${String(r.monthNum).padStart(2, '0')}`
    const pt = bucketMap.get(key)
    if (pt) pt.prevDeliveryTotal = Number(r.cnt || 0)
  }

  for (const r of unwrap(returnsRes, [], 'returns')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) {
      pt.returnsLineman = Number(r.linemanCnt || 0)
      pt.returnsNormal = Number(r.normalCnt || 0)
      pt.returnsTotal = Number(r.totalCnt || 0)
    }
  }

  for (const r of unwrap(repossessRes, [], 'repossess')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) pt.repossessions = Number(r.cnt || 0)
  }

  for (const r of unwrap(repairsReportedRes, [], 'repairsReported')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) {
      pt.repairsReported = Number(r.reportedCnt || 0)
      pt.repairsHeavy = Number(r.heavyCnt || 0)
      pt.repairsAccident = Number(r.accidentCnt || 0)
    }
  }

  for (const r of unwrap(repairsCompletedRes, [], 'repairsCompleted')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) {
      pt.repairsCompleted = Number(r.completedCnt || 0)
      pt.avgRepairDays = r.avgDays != null ? Math.round(Number(r.avgDays) * 10) / 10 : 0
    }
  }

  for (const r of unwrap(prevYearRepairsRes, [], 'prevYearRepairs')) {
    const key = `${filters.year}-${String(r.monthNum).padStart(2, '0')}`
    const pt = bucketMap.get(key)
    if (pt) pt.prevRepairsCompleted = Number(r.cnt || 0)
  }

  for (const r of unwrap(replacementsOutRes, [], 'replacementsOut')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) pt.replacementsOut = Number(r.cnt || 0)
  }

  for (const r of unwrap(replacementsReturnedRes, [], 'replacementsReturned')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) pt.replacementsReturned = Number(r.cnt || 0)
  }

  for (const r of unwrap(policyRenewalsRes, [], 'policyRenewals')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) pt.policyRenewals = Number(r.cnt || 0)
  }

  for (const r of unwrap(periodExpiringRes, [], 'periodExpiring')) {
    const pt = bucketMap.get(r.bucketKey)
    if (pt) {
      pt.insuranceExpiring = Number(r.insuranceExpiring || 0)
      pt.actExpiring = Number(r.actExpiring || 0)
      pt.vehicleTaxExpiring = Number(r.vehicleTaxExpiring || 0)
      pt.meterTaxExpiring = Number(r.meterTaxExpiring || 0)
    }
  }

  const series = buckets.map((b) => {
    const pt = bucketMap.get(b.key)!
    pt.netFleetAddition = pt.deliveryTotal - pt.returnsTotal
    return pt
  })

  const complianceData = unwrap(
    complianceAndForecastRes,
    { pillars: [], forecastMap: new Map() },
    'complianceAndForecast'
  )

  const expiryForecastSeries = forwardBuckets.map((fb) => {
    const found = complianceData.forecastMap.get(fb.key)
    return {
      key: fb.key,
      shortLabel: fb.shortLabel,
      fullLabel: fb.fullLabel,
      insuranceExpiring: found?.insuranceExpiring ?? 0,
      actExpiring: found?.actExpiring ?? 0,
      vehicleTaxExpiring: found?.vehicleTaxExpiring ?? 0,
      meterTaxExpiring: found?.meterTaxExpiring ?? 0,
    }
  })

  const defaultFilterOptions: PerformanceFilterOptions = {
    years: [today.year, today.year - 1],
    companies: [
      { value: 'ALL', label: 'ทุกบริษัท (EV7 + GI)' },
      { value: 'EV7', label: 'EV7' },
      { value: 'GI', label: 'GI' },
    ],
    projects: [{ value: 'ALL', label: 'ทุกโปรเจกต์' }],
    models: [{ value: 'ALL', label: 'ทุกรุ่นรถยนต์' }],
  }

  const defaultSnapshot: PortfolioLiveSnapshot = {
    totalFleet: 0,
    activeOnRoad: 0,
    onRentOnRoad: 0,
    onRentInMaintenance: 0,
    availableNew: 0,
    availableUsed: 0,
    productionPipeline: 0,
    inMaintenanceTotal: 0,
    replacementActive: 0,
    replacementReady: 0,
    utilizationRate: 0,
  }

  return {
    filters,
    filterOptions: unwrap(filterMetaRes, defaultFilterOptions, 'filterMeta'),
    periodSummaryLabel: buildPeriodSummaryLabel(filters, buckets),
    series,
    expiryForecastSeries,
    portfolioSnapshot: unwrap(portfolioSnapshotRes, defaultSnapshot, 'portfolioSnapshot'),
    kpis: buildExecutiveKpis(series, filters.granularity),
    garageScorecard: unwrap(garageScorecardRes, [], 'garageScorecard'),
    problemBreakdown: unwrap(problemBreakdownRes, [], 'problemBreakdown'),
    returnReasonBreakdown: unwrap(returnReasonsRes, [], 'returnReasons'),
    compliancePillars: complianceData.pillars,
    fetchedAt: new Date().toISOString(),
    mockMode: false,
  }
}

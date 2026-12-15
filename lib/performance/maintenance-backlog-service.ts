import { sql } from '@/lib/mssql'
import { env } from '@/lib/env'
import { getBangkokTodayParts } from './date-buckets'
import { bindInventoryFilters, derivedCompanyExpr, getPerformanceDbPool } from './performance-service'
import { buildMockReplacementRawTable, fetchReplacementFleetRawTable } from './replacement-raw-service'
import type {
  BacklogMonthSnapshot,
  BacklogRawVehicleDetailRow,
  CompletedSlaRawDetailRow,
  InsuranceCompanyTierCell,
  MaintenanceBacklogQueryFilters,
  MaintenanceBacklogReportResponse,
  OwnershipSegmentCode,
  RepairDurationBucketCode,
  SeriesLegendOption,
} from './maintenance-backlog-types'

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
]

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

const TIER_COLOR_PALETTE = [
  '#4f46e5', // Indigo (ชั้น 1)
  '#0ea5e9', // Sky (ชั้น 2 / ภาคสมัครใจ)
  '#f59e0b', // Amber (ชั้น 3)
  '#8b5cf6', // Violet (2+, 3+)
  '#10b981', // Emerald
  '#94a3b8', // Slate (ไม่ระบุ/ไม่มีข้อมูล)
]

const COMPANY_COLOR_PALETTE = [
  '#059669', // Emerald
  '#2563eb', // Blue
  '#7c3aed', // Violet
  '#ea580c', // Orange
  '#0891b2', // Cyan
  '#db2777', // Pink
  '#94a3b8', // Slate
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function daysBetweenIsoDates(startIso: string, endIso: string): number {
  const [y1, m1, d1] = startIso.slice(0, 10).split('-').map((n) => parseInt(n, 10))
  const [y2, m2, d2] = endIso.slice(0, 10).split('-').map((n) => parseInt(n, 10))
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0
  const ms1 = Date.UTC(y1, m1 - 1, d1)
  const ms2 = Date.UTC(y2, m2 - 1, d2)
  return Math.max(0, Math.round((ms2 - ms1) / 86400000))
}

export function classifyDurationBucket(days: number): {
  code: RepairDurationBucketCode
  label: string
} {
  if (days <= 7) return { code: 'D_0_7', label: 'ภายใน 7 วัน (0–7 วัน)' }
  if (days <= 14) return { code: 'D_8_14', label: '8–14 วัน (ภายใน 14 วัน)' }
  if (days <= 30) return { code: 'D_15_30', label: '15–30 วัน (ภายใน 30 วัน)' }
  return { code: 'D_GT_30', label: 'เกิน 30 วัน (>30 วัน)' }
}

export function ownershipLabelOf(code: OwnershipSegmentCode): string {
  switch (code) {
    case 'CONTRACT_WITH_REPLACEMENT':
      return 'มีสัญญา (มีรถทดแทน)'
    case 'CONTRACT_NO_REPLACEMENT':
      return 'มีสัญญา (ไม่มีรถทดแทน)'
    case 'NO_OWNER':
      return 'ไม่มีเจ้าของ (รถว่าง/ปรับสภาพ)'
  }
}

interface EomBucketMeta {
  monthKey: string
  shortLabel: string
  fullLabel: string
  monthStartDate: string
  cutoffDate: string
  isPartialCurrentMonth: boolean
  isLiveTodayCutoff: boolean
}

/**
 * Build trailing N completed End-of-Month buckets (e.g. 6 closed EOMs),
 * optionally appending the current live snapshot (as-of today in Bangkok time).
 */
export function buildTrailingEomBuckets(
  monthCount: number,
  includeCurrentMonth: boolean
): EomBucketMeta[] {
  const today = getBangkokTodayParts()
  const clamped = Math.min(Math.max(monthCount, 3), 24)
  const lastDayOfCurrentMonth = new Date(Date.UTC(today.year, today.month, 0)).getUTCDate()
  const isTodayExactEom = today.day === lastDayOfCurrentMonth

  const baseAnchorOffset = isTodayExactEom ? 0 : -1
  const buckets: EomBucketMeta[] = []

  for (let i = clamped - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(today.year, today.month - 1 + baseAnchorOffset - i, 1))
    const y = dt.getUTCFullYear()
    const m = dt.getUTCMonth() + 1
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const buddhistYear = y + 543
    const buddhistShort = String(buddhistYear).slice(-2)
    const monthKey = `${y}-${pad2(m)}`
    const cutoffDate = `${monthKey}-${pad2(lastDay)}`

    buckets.push({
      monthKey,
      shortLabel: `${THAI_MONTHS_SHORT[m - 1]} ${buddhistShort}`,
      fullLabel: `สิ้นเดือน ${THAI_MONTHS_FULL[m - 1]} ${buddhistYear}`,
      monthStartDate: `${monthKey}-01`,
      cutoffDate,
      isPartialCurrentMonth: false,
      isLiveTodayCutoff: cutoffDate === today.dateStr,
    })
  }

  if (includeCurrentMonth && !isTodayExactEom) {
    const y = today.year
    const m = today.month
    const buddhistYear = y + 543
    const buddhistShort = String(buddhistYear).slice(-2)
    const monthKey = `${y}-${pad2(m)}`

    buckets.push({
      monthKey,
      shortLabel: `${THAI_MONTHS_SHORT[m - 1]} ${buddhistShort} (ปัจจุบัน)`,
      fullLabel: `${THAI_MONTHS_FULL[m - 1]} ${buddhistYear} (ณ ${today.day} ${THAI_MONTHS_SHORT[m - 1]})`,
      monthStartDate: `${monthKey}-01`,
      cutoffDate: today.dateStr,
      isPartialCurrentMonth: true,
      isLiveTodayCutoff: true,
    })
  }

  return buckets
}

interface RawSqlVehicleRow {
  InventoryItemID: number
  RegisterNo: string | null
  VinNo: string | null
  Model: string | null
  InventoryProject: string | null
  Project: string | null
  DerivedCompany: string
  CurrentStatus: string | null
  CurrentStatusType: string | null
  CurrentLocation: string | null
  VehicleFallbackDateStr: string | null
  PolicyNo: string | null
  PolicyInsuranceType: string | null
  PolicyInsuranceCompany: string | null
  PolicyStartDateStr: string | null
  PolicyEndDateStr: string | null
}

interface RawSqlTicketRow {
  MaintenanceItemID: number
  InventoryItemID: number
  IssueTitle: string | null
  CarStatusCode: string | null
  ProblemTypeCode: string | null
  FaultPartyCode: string | null
  CarCaseCode: string | null
  ServiceLocationCode: string | null
  InsuranceCode: string | null
  ClaimNumber: string | null
  TicketContractNo: string | null
  DriverName: string | null
  EntryDateStr: string | null
  FinishDateStr: string | null
  CloseDateStr: string | null
}

interface RawSqlReplacementRow {
  MaintenanceItemID: number
  ReplacementVin: string | null
  ReplacementRegNo: string | null
  StartDateStr: string | null
  ReturnDateStr: string | null
}

interface RawSqlContractIntervalRow {
  VinNo: string
  ContractNo: string | null
  StartDateStr: string
  EndDateStr: string | null
}

interface RawSqlPolicyLogRow {
  VinNo: string
  PolicyType: string | null
  PolicyNo: string | null
  StartDateStr: string | null
  EndDateStr: string | null
}

function normalizeCompanyMatchKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/จำกัด|\(มหาชน\)|มหาชน|บริษัท|ประกันภัย|insurance|co\.,ltd\.|\s+|_|-/g, '')
    .trim()
}

function buildMockBacklogReport(
  filters: MaintenanceBacklogQueryFilters
): MaintenanceBacklogReportResponse {
  const buckets = buildTrailingEomBuckets(filters.months, filters.includeCurrentMonth)

  const tierDefs = [
    { code: 'DV1', label: 'ประกันภัยชั้น 1', color: TIER_COLOR_PALETTE[0] },
    { code: 'DV3', label: 'ประกันภัยชั้น 3', color: TIER_COLOR_PALETTE[2] },
    { code: 'DV5', label: 'ประกันภัย 2+, 3+', color: TIER_COLOR_PALETTE[3] },
    { code: 'NONE', label: 'ไม่มีข้อมูลกรมธรรม์ / ซ่อมเอง', color: TIER_COLOR_PALETTE[5] },
  ]
  const compDefs = [
    { code: 'ICARE_INSURANCE', label: 'ไอแคร์ประกันภัย', color: COMPANY_COLOR_PALETTE[0] },
    { code: 'MUANGTHAI_INSURANCE', label: 'เมืองไทยประกันภัย', color: COMPANY_COLOR_PALETTE[1] },
    { code: 'VIRIYA_INSURANCE', label: 'วิริยะประกันภัย', color: COMPANY_COLOR_PALETTE[2] },
    { code: 'NONE', label: 'ไม่มีประกัน / ไม่ระบุ', color: COMPANY_COLOR_PALETTE[6] },
  ]

  const snapshots: BacklogMonthSnapshot[] = buckets.map((b, idx) => {
    const withRepl = 145 + idx * 8
    const contractNoRepl = 210 - idx * 4
    const noOwner = 165 + (idx % 3) * 11
    const total = withRepl + contractNoRepl + noOwner

    const dv1 = Math.round(total * 0.68)
    const dv3 = Math.round(total * 0.16)
    const dv5 = Math.round(total * 0.06)
    const tierNone = Math.max(0, total - dv1 - dv3 - dv5)

    const icare = Math.round(total * 0.62)
    const muangthai = Math.round(total * 0.18)
    const viriya = Math.round(total * 0.08)
    const compNone = Math.max(0, total - icare - muangthai - viriya)

    const c7 = 110 + idx * 6
    const c14 = 64 + (idx % 2) * 7
    const c30 = 42 - idx * 2
    const cGt30 = 24 - idx
    const cTotal = c7 + c14 + c30 + cGt30

    const crossTab: InsuranceCompanyTierCell[] = [
      { companyCode: 'ICARE_INSURANCE', companyLabel: 'ไอแคร์ประกันภัย', tierCode: 'DV1', tierLabel: 'ประกันภัยชั้น 1', count: Math.round(icare * 0.82) },
      { companyCode: 'ICARE_INSURANCE', companyLabel: 'ไอแคร์ประกันภัย', tierCode: 'DV3', tierLabel: 'ประกันภัยชั้น 3', count: icare - Math.round(icare * 0.82) },
      { companyCode: 'MUANGTHAI_INSURANCE', companyLabel: 'เมืองไทยประกันภัย', tierCode: 'DV1', tierLabel: 'ประกันภัยชั้น 1', count: muangthai },
      { companyCode: 'VIRIYA_INSURANCE', companyLabel: 'วิริยะประกันภัย', tierCode: 'DV3', tierLabel: 'ประกันภัยชั้น 3', count: viriya },
      { companyCode: 'NONE', companyLabel: 'ไม่มีประกัน / ไม่ระบุ', tierCode: 'NONE', tierLabel: 'ไม่มีข้อมูลกรมธรรม์ / ซ่อมเอง', count: compNone },
    ]

    return {
      monthKey: b.monthKey,
      shortLabel: b.shortLabel,
      fullLabel: b.fullLabel,
      cutoffDate: b.cutoffDate,
      monthStartDate: b.monthStartDate,
      isPartialCurrentMonth: b.isPartialCurrentMonth,
      totalBacklogCars: total,
      totalBacklogTickets: Math.round(total * 1.18),
      withContractTotal: withRepl + contractNoRepl,
      withReplacement: withRepl,
      contractWithoutReplacement: contractNoRepl,
      noOwner,
      backlogAging0to7: Math.round(total * 0.22),
      backlogAging8to14: Math.round(total * 0.19),
      backlogAging15to30: Math.round(total * 0.27),
      backlogAgingOver30: total - Math.round(total * 0.22) - Math.round(total * 0.19) - Math.round(total * 0.27),
      avgBacklogAgeDays: 24.5 - idx * 0.6,
      backlogHeavyCount: Math.round(total * 0.34),
      backlogLightCount: Math.round(total * 0.48),
      backlogOtherCaseCount: total - Math.round(total * 0.34) - Math.round(total * 0.48),
      insuranceByTier: { DV1: dv1, DV3: dv3, DV5: dv5, NONE: tierNone },
      insuranceByCompany: {
        ICARE_INSURANCE: icare,
        MUANGTHAI_INSURANCE: muangthai,
        VIRIYA_INSURANCE: viriya,
        NONE: compNone,
      },
      insuranceCrossTab: crossTab,
      hasClaimNumberCount: Math.round(total * 0.74),
      completedTotalCars: cTotal,
      completedWithin7Days: c7,
      completed8To14Days: c14,
      completed15To30Days: c30,
      completedOver30Days: cGt30,
      avgCompletedRepairDays: Math.round((11.8 - idx * 0.3) * 10) / 10,
    }
  })

  return {
    filters,
    periodRangeLabel:
      buckets.length > 0
        ? `${buckets[0].fullLabel} – ${buckets[buckets.length - 1].fullLabel}`
        : '',
    snapshots,
    insuranceTierOptions: tierDefs.map((t) => ({
      ...t,
      totalCount: snapshots.reduce((acc, s) => acc + (s.insuranceByTier[t.code] || 0), 0),
    })),
    insuranceCompanyOptions: compDefs.map((c) => ({
      ...c,
      totalCount: snapshots.reduce((acc, s) => acc + (s.insuranceByCompany[c.code] || 0), 0),
    })),
    latestCrossTab: snapshots[snapshots.length - 1]?.insuranceCrossTab ?? [],
    backlogDetails: [],
    completedDetails: [],
    replacementFleetRaw: filters.includeDetails ? buildMockReplacementRawTable() : undefined,
    fetchedAt: new Date().toISOString(),
    mockMode: true,
  }
}

export async function getMaintenanceBacklogTrendReport(
  filters: MaintenanceBacklogQueryFilters
): Promise<MaintenanceBacklogReportResponse> {
  if (env.MOCK_MODE) {
    return buildMockBacklogReport(filters)
  }

  const pool = await getPerformanceDbPool()
  if (!pool) {
    return buildMockBacklogReport(filters)
  }

  const buckets = buildTrailingEomBuckets(filters.months, filters.includeCurrentMonth)
  const earliestStartDate = buckets[0]?.monthStartDate || '2026-01-01'
  const latestCutoffDate = buckets[buckets.length - 1]?.cutoffDate || getBangkokTodayParts().dateStr

  // 1. Master Lookups
  const masterSubReq = pool.request()
  const masterInsTypeReq = pool.request()

  // 2. PRIMARY SOURCE OF TRUTH: dbo.EV_InventoryItem
  //    Fetch all vehicles that EITHER currently have i.Status = 'MAINTENANCE'
  //    OR had maintenance tickets touching the [earliestStartDate .. latestCutoffDate] window.
  const vehiclesReq = pool.request()
  vehiclesReq.input('earliestStart', sql.VarChar(19), `${earliestStartDate} 00:00:00`)
  const vehicleFilterSql = bindInventoryFilters(vehiclesReq, 'i', filters)

  // 3. Maintenance Tickets for those vehicles
  const ticketsReq = pool.request()
  ticketsReq.input('earliestStart', sql.VarChar(19), `${earliestStartDate} 00:00:00`)
  ticketsReq.input('latestCutoff', sql.VarChar(19), `${latestCutoffDate} 23:59:59`)
  const ticketFilterSql = bindInventoryFilters(ticketsReq, 'i', filters)

  // 4. Replacement Car Pairings
  const replReq = pool.request()

  // 5. Rental Contracts
  const contractsReq = pool.request()
  const contractInvFilterSql = bindInventoryFilters(contractsReq, 'i', filters)

  // 6. Historical PolicyLog entries
  const policyLogReq = pool.request()

  const [
    masterSubRes,
    masterInsTypeRes,
    vehiclesRes,
    ticketsRes,
    replRes,
    contractsRes,
    policyLogRes,
    replacementFleetRaw,
  ] = await Promise.all([
    masterSubReq.query(`
      SELECT Type, LTRIM(RTRIM(StatusCode)) AS StatusCode, LTRIM(RTRIM(StatusName)) AS StatusName
      FROM dbo.EV_MsSubStatus
      WHERE Type IN (
        'INSURANCE',
        'MAINTENANCE_PROBLEM_TYPE',
        'DAMAGE',
        'FAULT_PARTY',
        'LOCATION',
        'STATUS_TYPE_MAINTENANCE',
        'MAINTENANCE_CAR_STATUS'
      )
        AND IsActive = 1
    `),
    masterInsTypeReq.query(`
      SELECT LTRIM(RTRIM(TypeCode)) AS TypeCode, LTRIM(RTRIM(TypeName)) AS TypeName, SortOrder
      FROM dbo.EV_MsInsuranceType
      WHERE Category = 'VOLUNTARY' AND IsActive = 1
      ORDER BY SortOrder ASC
    `).catch(() => ({ recordset: [] })),
    vehiclesReq.query(`
      SELECT
        i.InventoryItemID,
        NULLIF(LTRIM(RTRIM(i.RegisterNo)), '') AS RegisterNo,
        NULLIF(LTRIM(RTRIM(i.VinNo)), '') AS VinNo,
        ISNULL(NULLIF(LTRIM(RTRIM(i.Model)), ''), N'ไม่ระบุ') AS Model,
        ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS InventoryProject,
        ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS Project,
        ${derivedCompanyExpr('i')} AS DerivedCompany,
        LTRIM(RTRIM(i.Status)) AS CurrentStatus,
        LTRIM(RTRIM(i.StatusType)) AS CurrentStatusType,
        LTRIM(RTRIM(i.CurrentLocation)) AS CurrentLocation,
        CONVERT(VARCHAR(10), COALESCE(i.UpdateDate, i.CreateDate), 23) AS VehicleFallbackDateStr,
        LTRIM(RTRIM(p.InsurancePolicyNo)) AS PolicyNo,
        LTRIM(RTRIM(p.InsuranceType)) AS PolicyInsuranceType,
        LTRIM(RTRIM(p.InsuranceCompany)) AS PolicyInsuranceCompany,
        CONVERT(VARCHAR(10), p.InsuranceStartDate, 23) AS PolicyStartDateStr,
        CONVERT(VARCHAR(10), p.InsuranceEndDate, 23) AS PolicyEndDateStr
      FROM dbo.EV_InventoryItem i
      LEFT JOIN dbo.EV_Policy p ON i.VinNo = p.VinNo AND p.IsActive = 1
      WHERE i.IsActive = 1
        AND (
          i.Status = 'MAINTENANCE'
          OR EXISTS (
            SELECT 1
            FROM dbo.EV_MaintenanceItem mx
            WHERE mx.InventoryItemID = i.InventoryItemID
              AND mx.IsActive = 1
              AND (
                COALESCE(mx.MaintenanceReturnDate, mx.MaintenanceFinishDate, mx.UpdateDate) >= CAST(@earliestStart AS DATETIME)
                OR mx.CarStatusCode NOT IN ('COMPLETE', 'STILL_WORK')
              )
          )
        )
        ${vehicleFilterSql}
    `),
    ticketsReq.query(`
      SELECT
        m.MaintenanceItemID,
        m.InventoryItemID,
        m.IssueTitle,
        LTRIM(RTRIM(m.CarStatusCode)) AS CarStatusCode,
        LTRIM(RTRIM(m.ProblemTypeCode)) AS ProblemTypeCode,
        LTRIM(RTRIM(m.FaultPartyCode)) AS FaultPartyCode,
        LTRIM(RTRIM(m.CarCaseCode)) AS CarCaseCode,
        LTRIM(RTRIM(m.ServiceLocationCode)) AS ServiceLocationCode,
        LTRIM(RTRIM(m.InsuranceCode)) AS InsuranceCode,
        LTRIM(RTRIM(m.ClaimNumber)) AS ClaimNumber,
        LTRIM(RTRIM(m.ContractNo)) AS TicketContractNo,
        LTRIM(RTRIM(m.DriverName)) AS DriverName,
        CONVERT(VARCHAR(10), COALESCE(m.MaintenanceStartDate, m.ReportDate, m.CreateDate), 23) AS EntryDateStr,
        CONVERT(VARCHAR(10), COALESCE(m.MaintenanceFinishDate, m.MaintenanceReturnDate), 23) AS FinishDateStr,
        CONVERT(VARCHAR(10), COALESCE(m.MaintenanceReturnDate, m.MaintenanceFinishDate, m.UpdateDate, m.CreateDate), 23) AS CloseDateStr
      FROM dbo.EV_MaintenanceItem m
      INNER JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
      WHERE m.IsActive = 1
        AND i.IsActive = 1
        AND m.CarStatusCode <> 'STILL_WORK'
        AND COALESCE(m.MaintenanceStartDate, m.ReportDate, m.CreateDate) <= CAST(@latestCutoff AS DATETIME)
        AND (
          i.Status = 'MAINTENANCE'
          OR m.CarStatusCode <> 'COMPLETE'
          OR COALESCE(m.MaintenanceReturnDate, m.MaintenanceFinishDate, m.UpdateDate) >= CAST(@earliestStart AS DATETIME)
        )
        ${ticketFilterSql}
      ORDER BY m.MaintenanceItemID DESC
    `),
    replReq.query(`
      SELECT
        r.MaintenanceItemID,
        LTRIM(RTRIM(r.VinNo)) AS ReplacementVin,
        LTRIM(RTRIM(rc.RegisterNo)) AS ReplacementRegNo,
        CONVERT(VARCHAR(10), COALESCE(r.ReplacementStartDate, r.CreateDate), 23) AS StartDateStr,
        CONVERT(VARCHAR(10), r.ReplacementReturnDate, 23) AS ReturnDateStr
      FROM dbo.EV_ReplacementItem r
      LEFT JOIN dbo.EV_InventoryItem rc ON r.VinNo = rc.VinNo AND rc.IsActive = 1
      WHERE r.IsActive = 1
        AND r.MaintenanceItemID IS NOT NULL
    `),
    contractsReq.query(`
      SELECT
        LTRIM(RTRIM(v.VinNo)) AS VinNo,
        LTRIM(RTRIM(v.ContractNo)) AS ContractNo,
        CONVERT(VARCHAR(10), v.ReleaseDate, 23) AS StartDateStr,
        CASE
          WHEN v.ContractCancellationDate IS NOT NULL AND ret.MinReturnDate IS NOT NULL THEN
            CASE
              WHEN v.ContractCancellationDate <= ret.MinReturnDate
                THEN CONVERT(VARCHAR(10), v.ContractCancellationDate, 23)
              ELSE CONVERT(VARCHAR(10), ret.MinReturnDate, 23)
            END
          WHEN v.ContractCancellationDate IS NOT NULL
            THEN CONVERT(VARCHAR(10), v.ContractCancellationDate, 23)
          WHEN ret.MinReturnDate IS NOT NULL
            THEN CONVERT(VARCHAR(10), ret.MinReturnDate, 23)
          ELSE NULL
        END AS EndDateStr
      FROM dbo.View_AccumarateReleaseCar v
      INNER JOIN dbo.EV_InventoryItem i ON v.VinNo = i.VinNo AND i.IsActive = 1
      OUTER APPLY (
        SELECT MIN(COALESCE(rt.ReturnDate, rt.ReceiveDate)) AS MinReturnDate
        FROM dbo.EV_ReturnItem rt
        WHERE rt.VinNo = v.VinNo
          AND COALESCE(rt.ReturnDate, rt.ReceiveDate) >= v.ReleaseDate
      ) ret
      WHERE v.ReleaseDate IS NOT NULL
        AND (
          i.Status = 'MAINTENANCE'
          OR EXISTS (
            SELECT 1
            FROM dbo.EV_MaintenanceItem mx
            WHERE mx.InventoryItemID = i.InventoryItemID AND mx.IsActive = 1
          )
        )
        ${contractInvFilterSql}
    `),
    policyLogReq.query(`
      SELECT
        LTRIM(RTRIM(pl.VinNo)) AS VinNo,
        LTRIM(RTRIM(pl.PolicyType)) AS PolicyType,
        LTRIM(RTRIM(pl.PolicyNo)) AS PolicyNo,
        CONVERT(VARCHAR(10), pl.StartDate, 23) AS StartDateStr,
        CONVERT(VARCHAR(10), pl.EndDate, 23) AS EndDateStr
      FROM dbo.EV_PolicyLog pl
      WHERE pl.DocType = 'INSURANCE'
        AND pl.IsActive = 1
        AND pl.PolicyType IS NOT NULL
      ORDER BY pl.LogID DESC
    `).catch(() => ({ recordset: [] })),
    filters.includeDetails
      ? fetchReplacementFleetRawTable({
          company: filters.company,
          project: filters.project,
          model: filters.model,
        })
      : Promise.resolve(undefined),
  ])

  // ─── Dynamic Master Dictionaries ────────────────────────────────────────
  const problemMap = new Map<string, string>()
  const damageMap = new Map<string, string>()
  const faultMap = new Map<string, string>([
    ['FAULT_DRIVER', 'คนขับ'],
    ['DRIVER', 'คนขับ'],
    ['FAULT_COUNTERPARTY', 'คู่กรณี'],
    ['COUNTERPART', 'คู่กรณี'],
    ['FAULT_MANUFACTURER', 'ผู้ผลิต'],
    ['MANUFACTURER', 'ผู้ผลิต'],
    ['FAULT_OTHER', 'อื่นๆ'],
    ['OTHER', 'อื่นๆ'],
  ])
  const locationMap = new Map<string, string>()
  const invSubStatusMap = new Map<string, string>([
    ['ON_RENT_MAINTENANCE', 'รถเช่าเข้าซ่อม'],
    ['NEW_MAINTENANCE', 'รถใหม่เข้าซ่อม'],
    ['USE_MAINTENANCE', 'รถใช้แล้วเข้าซ่อม'],
    ['REPLACEMENT_MAINTENANCE', 'รถสำรองเข้าซ่อม'],
    ['READY_PICKUP_MAINTENANCE', 'รถซ่อมเสร็จ รอลูกค้ามารับ'],
  ])
  const ticketStatusMap = new Map<string, string>([
    ['IN_MAINTENANCE', 'กำลังซ่อม'],
    ['WAITING_FOR_MAINTENANCE', 'รอเข้าซ่อม'],
    ['READY_PICKUP_MAINTENANCE', 'ซ่อมเสร็จ รอมารับ'],
    ['GARAGE_COMPLETE', 'ซ่อมเสร็จ รอมารับ'],
    ['COMPLETE', 'ปิดเคสแล้ว'],
  ])
  const masterInsCompanyByCode = new Map<string, string>()
  const masterInsCodeByNormName = new Map<string, { code: string; label: string }>()

  for (const row of masterSubRes.recordset as Array<{
    Type: string
    StatusCode: string
    StatusName: string
  }>) {
    if (!row.StatusCode || !row.StatusName) continue
    if (row.Type === 'MAINTENANCE_PROBLEM_TYPE') {
      problemMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'DAMAGE') {
      damageMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'FAULT_PARTY') {
      faultMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'LOCATION') {
      locationMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'STATUS_TYPE_MAINTENANCE') {
      invSubStatusMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'MAINTENANCE_CAR_STATUS') {
      ticketStatusMap.set(row.StatusCode, row.StatusName)
    } else if (row.Type === 'INSURANCE') {
      masterInsCompanyByCode.set(row.StatusCode, row.StatusName)
      const norm = normalizeCompanyMatchKey(row.StatusName)
      if (norm) {
        masterInsCodeByNormName.set(norm, { code: row.StatusCode, label: row.StatusName })
      }
    }
  }

  const tierLabelByCode = new Map<string, string>()
  const orderedTierCodes: string[] = []
  for (const row of masterInsTypeRes.recordset as Array<{
    TypeCode: string
    TypeName: string
  }>) {
    if (!row.TypeCode || !row.TypeName) continue
    tierLabelByCode.set(row.TypeCode, row.TypeName)
    orderedTierCodes.push(row.TypeCode)
  }
  if (tierLabelByCode.size === 0) {
    const defaults: Array<[string, string]> = [
      ['DV1', 'ประกันภัยชั้น 1'],
      ['DV2', 'ประกันภัยชั้น 2'],
      ['DV3', 'ประกันภัยชั้น 3'],
      ['DV5', 'ประกันภัย 2+, 3+'],
    ]
    for (const [c, l] of defaults) {
      tierLabelByCode.set(c, l)
      orderedTierCodes.push(c)
    }
  }
  // Map single-upload generic voluntary prefix code ('PLMV') to clear Thai label
  if (!tierLabelByCode.has('PLMV')) {
    tierLabelByCode.set('PLMV', 'ประกันภาคสมัครใจ (ไม่ระบุชั้น)')
    orderedTierCodes.push('PLMV')
  }
  if (!tierLabelByCode.has('PLMC')) {
    tierLabelByCode.set('PLMC', 'เฉพาะ พ.ร.บ.')
  }
  if (!tierLabelByCode.has('DAC')) {
    tierLabelByCode.set('DAC', 'เฉพาะ พ.ร.บ.')
  }

  const TIER_NO_INSURANCE = 'NO_INSURANCE'
  const TIER_UNSPECIFIED = 'UNSPECIFIED_TIER'
  tierLabelByCode.set(TIER_NO_INSURANCE, 'ไม่มีประกันภัย')
  tierLabelByCode.set(TIER_UNSPECIFIED, 'ยังไม่ระบุชั้นกรมธรรม์')

  const COMP_NONE = 'NONE_OR_UNSPECIFIED'
  const dynamicCompanyLabels = new Map<string, string>(masterInsCompanyByCode)
  dynamicCompanyLabels.set(COMP_NONE, 'ไม่มีประกัน / ไม่ระบุ')

  const resolveInsuranceCompany = (
    ticketInsCode: string | null | undefined,
    policyCompanyText: string | null | undefined
  ): { code: string; label: string; source: string } => {
    const code = (ticketInsCode || '').trim()
    if (code) {
      if (code === 'NO_INSURANCE') {
        return { code: COMP_NONE, label: 'ไม่มีประกัน / ไม่ระบุ', source: 'ระบุบนใบซ่อม (ไม่มีประกัน)' }
      }
      const mapped = dynamicCompanyLabels.get(code)
      if (mapped) {
        return { code, label: mapped, source: 'ระบุบนใบซ่อม' }
      }
      const normTicket = normalizeCompanyMatchKey(code)
      for (const [normKey, entry] of Array.from(masterInsCodeByNormName.entries())) {
        if (normKey && (normTicket.includes(normKey) || normKey.includes(normTicket))) {
          return { code: entry.code, label: entry.label, source: 'ระบุบนใบซ่อม' }
        }
      }
      const cleanLabel = code.replace(/_/g, ' ')
      dynamicCompanyLabels.set(code, cleanLabel)
      return { code, label: cleanLabel, source: 'ระบุบนใบซ่อม' }
    }

    const pText = (policyCompanyText || '').trim()
    if (pText) {
      const normP = normalizeCompanyMatchKey(pText)
      for (const [normKey, entry] of Array.from(masterInsCodeByNormName.entries())) {
        if (normKey && (normP.includes(normKey) || normKey.includes(normP))) {
          return { code: entry.code, label: entry.label, source: 'อ้างอิงกรมธรรม์รถ' }
        }
      }
      const customCode = `POLICY_${normP.toUpperCase().slice(0, 24) || 'OTHER'}`
      if (!dynamicCompanyLabels.has(customCode)) {
        dynamicCompanyLabels.set(customCode, pText)
      }
      return {
        code: customCode,
        label: dynamicCompanyLabels.get(customCode) || pText,
        source: 'อ้างอิงกรมธรรม์รถ',
      }
    }

    return { code: COMP_NONE, label: 'ไม่มีประกัน / ไม่ระบุ', source: 'ไม่มีข้อมูล' }
  }

  // Index Vehicles, Tickets, Replacements, Contracts, PolicyLogs
  const vehicleById = new Map<number, RawSqlVehicleRow>()
  for (const v of vehiclesRes.recordset as RawSqlVehicleRow[]) {
    vehicleById.set(v.InventoryItemID, v)
  }

  const ticketsByVehicle = new Map<number, RawSqlTicketRow[]>()
  for (const t of ticketsRes.recordset as RawSqlTicketRow[]) {
    if (!vehicleById.has(t.InventoryItemID)) continue
    const list = ticketsByVehicle.get(t.InventoryItemID) || []
    list.push(t)
    ticketsByVehicle.set(t.InventoryItemID, list)
  }

  const replacementsByTicket = new Map<number, RawSqlReplacementRow[]>()
  for (const r of replRes.recordset as RawSqlReplacementRow[]) {
    const list = replacementsByTicket.get(r.MaintenanceItemID) || []
    list.push(r)
    replacementsByTicket.set(r.MaintenanceItemID, list)
  }

  const contractsByVin = new Map<string, RawSqlContractIntervalRow[]>()
  for (const c of contractsRes.recordset as RawSqlContractIntervalRow[]) {
    if (!c.VinNo || !c.StartDateStr) continue
    const list = contractsByVin.get(c.VinNo) || []
    list.push(c)
    contractsByVin.set(c.VinNo, list)
  }

  const policyLogsByVin = new Map<string, RawSqlPolicyLogRow[]>()
  for (const pl of policyLogRes.recordset as RawSqlPolicyLogRow[]) {
    if (!pl.VinNo) continue
    const list = policyLogsByVin.get(pl.VinNo) || []
    list.push(pl)
    policyLogsByVin.set(pl.VinNo, list)
  }

  const normalizeKnownTier = (rawCode: string): { code: string; label: string } => {
    const upper = rawCode.trim().toUpperCase()
    const label = tierLabelByCode.get(upper) || upper
    if (!tierLabelByCode.has(upper)) {
      tierLabelByCode.set(upper, label)
      orderedTierCodes.push(upper)
    }
    return { code: upper, label }
  }

  const resolveInsuranceTierAtDate = (
    veh: RawSqlVehicleRow,
    ticketInsCode: string | null | undefined,
    targetDate: string
  ): { tierCode: string; tierLabel: string; policyNo: string } => {
    if ((ticketInsCode || '').trim() === 'NO_INSURANCE') {
      return {
        tierCode: TIER_NO_INSURANCE,
        tierLabel: tierLabelByCode.get(TIER_NO_INSURANCE)!,
        policyNo: '-',
      }
    }

    const vin = (veh.VinNo || '').trim()
    if (
      veh.PolicyInsuranceType &&
      (!veh.PolicyStartDateStr || veh.PolicyStartDateStr <= targetDate)
    ) {
      const norm = normalizeKnownTier(veh.PolicyInsuranceType)
      return {
        tierCode: norm.code,
        tierLabel: norm.label,
        policyNo: veh.PolicyNo || '-',
      }
    }

    if (vin && policyLogsByVin.has(vin)) {
      const logs = policyLogsByVin.get(vin)!
      const matched = logs.find(
        (l) =>
          l.PolicyType &&
          (!l.StartDateStr || l.StartDateStr <= targetDate) &&
          (!l.EndDateStr || l.EndDateStr >= targetDate)
      )
      if (matched && matched.PolicyType) {
        const norm = normalizeKnownTier(matched.PolicyType)
        return {
          tierCode: norm.code,
          tierLabel: norm.label,
          policyNo: matched.PolicyNo || veh.PolicyNo || '-',
        }
      }
    }

    if (veh.PolicyInsuranceType) {
      const norm = normalizeKnownTier(veh.PolicyInsuranceType)
      return {
        tierCode: norm.code,
        tierLabel: norm.label,
        policyNo: veh.PolicyNo || '-',
      }
    }

    return {
      tierCode: TIER_UNSPECIFIED,
      tierLabel: tierLabelByCode.get(TIER_UNSPECIFIED)!,
      policyNo: veh.PolicyNo || '-',
    }
  }

  const findActiveContractAtDate = (
    vinNo: string | null,
    ticketContractNo: string | null | undefined,
    driverName: string | null | undefined,
    targetDate: string
  ): string | null => {
    const vin = (vinNo || '').trim()
    if (vin && contractsByVin.has(vin)) {
      const intervals = contractsByVin.get(vin)!
      for (const iv of intervals) {
        if (iv.StartDateStr <= targetDate && (!iv.EndDateStr || iv.EndDateStr > targetDate)) {
          return iv.ContractNo || 'มีสัญญาเช่า'
        }
      }
    }

    const driver = (driverName || '').trim()
    if (
      ticketContractNo &&
      driver !== 'รถใหม่ยังไม่มีเจ้าของ' &&
      driver !== 'รถทดแทน'
    ) {
      if (vin && contractsByVin.has(vin)) {
        const matching = contractsByVin
          .get(vin)!
          .find((c) => c.ContractNo === ticketContractNo)
        if (matching && matching.EndDateStr && matching.EndDateStr <= targetDate) {
          return null
        }
      }
      return ticketContractNo
    }

    return null
  }

  const findReplacementAtDate = (
    ticketIds: number[],
    targetDate: string
  ): RawSqlReplacementRow | null => {
    for (const tid of ticketIds) {
      const repls = replacementsByTicket.get(tid)
      if (!repls) continue
      for (const r of repls) {
        const s = r.StartDateStr || '1900-01-01'
        if (s <= targetDate && (!r.ReturnDateStr || r.ReturnDateStr > targetDate)) {
          return r
        }
      }
    }
    return null
  }

  const formatDamageLabel = (code: string | null | undefined): string => {
    const c = (code || '').trim()
    if (!c) return 'ไม่ระบุความหนักเบา'
    if (damageMap.has(c)) return damageMap.get(c)!
    if (c === 'DAMAGE_HEAVY' || c.includes('หนัก')) return 'เคสซ่อมหนัก'
    if (c === 'DAMAGE_LIGHT' || c.includes('เบา')) return 'เคสซ่อมเบา'
    if (c === 'DAMAGE_TOTAL') return 'ไม่คุ้มค่าต่อการซ่อม'
    return c
  }

  const formatProblemLabel = (code: string | null | undefined): string => {
    const c = (code || '').trim()
    if (!c) return 'ไม่ระบุประเภทปัญหา'
    return problemMap.get(c) || c
  }

  const formatLocationLabel = (
    ticketLocCode: string | null | undefined,
    vehLocCode: string | null | undefined
  ): string => {
    const c = (ticketLocCode || vehLocCode || '').trim()
    if (!c) return 'ไม่ระบุอู่/ศูนย์ซ่อม'
    return locationMap.get(c) || c.replace(/_/g, ' ')
  }

  const formatFaultLabel = (code: string | null | undefined): string => {
    const c = (code || '').trim()
    if (!c) return '-'
    return faultMap.get(c) || c
  }

  // ─── Reconstruct Snapshots Anchored Primarily on EV_InventoryItem ───────
  const snapshots: BacklogMonthSnapshot[] = []
  const backlogDetails: BacklogRawVehicleDetailRow[] = []
  const completedDetails: CompletedSlaRawDetailRow[] = []

  const tierTotals = new Map<string, number>()
  const companyTotals = new Map<string, number>()
  const allVehicles = Array.from(vehicleById.values())

  for (const bucket of buckets) {
    const cutoff = bucket.cutoffDate

    let totalBacklogCars = 0
    let totalBacklogTickets = 0
    let withReplacement = 0
    let contractWithoutReplacement = 0
    let noOwner = 0

    let backlogAging0to7 = 0
    let backlogAging8to14 = 0
    let backlogAging15to30 = 0
    let backlogAgingOver30 = 0
    let sumBacklogAgeDays = 0

    let backlogHeavyCount = 0
    let backlogLightCount = 0
    let backlogOtherCaseCount = 0
    let hasClaimNumberCount = 0

    const insuranceByTier: Record<string, number> = {}
    const insuranceByCompany: Record<string, number> = {}
    const crossTabMap = new Map<string, InsuranceCompanyTierCell>()

    // A) Evaluate every vehicle under Inventory-First rules at `cutoff`
    for (const veh of allVehicles) {
      const vehTickets = ticketsByVehicle.get(veh.InventoryItemID) || []
      const isCurrentlyInMaintInventory = veh.CurrentStatus === 'MAINTENANCE'

      let activeTicketsAtCutoff: RawSqlTicketRow[] = []
      let isVehicleInMaintAtCutoff = false
      let isCurrentLiveCycle = false

      if (bucket.isLiveTodayCutoff) {
        // LIVE TODAY CUTOFF: Strict 1-to-1 anchor to EV_InventoryItem.Status = 'MAINTENANCE'
        if (!isCurrentlyInMaintInventory) continue
        isVehicleInMaintAtCutoff = true
        isCurrentLiveCycle = true
        activeTicketsAtCutoff = vehTickets.filter((t) => t.CarStatusCode !== 'COMPLETE')
      } else {
        // HISTORICAL EOM CUTOFF:
        // 1) Tickets that entered <= cutoff and had NOT closed case ('COMPLETE') by cutoff
        //    (Remember: EV_InventoryItem stays Status = 'MAINTENANCE' until case is closed 'COMPLETE'!)
        const openAtHistoricalEom = vehTickets.filter((t) => {
          if (!t.EntryDateStr || t.EntryDateStr > cutoff) return false
          if (t.CarStatusCode === 'COMPLETE') {
            // Was still in MAINTENANCE at cutoff if closed AFTER cutoff
            return !!t.CloseDateStr && t.CloseDateStr > cutoff
          }
          // Unclosed ticket: genuinely open only if the vehicle is STILL in MAINTENANCE today
          return isCurrentlyInMaintInventory
        })

        if (openAtHistoricalEom.length > 0) {
          isVehicleInMaintAtCutoff = true
          activeTicketsAtCutoff = openAtHistoricalEom
          isCurrentLiveCycle =
            isCurrentlyInMaintInventory &&
            openAtHistoricalEom.some((t) => t.CarStatusCode !== 'COMPLETE')
        } else if (isCurrentlyInMaintInventory) {
          // 2) Vehicle currently in Status = 'MAINTENANCE' with NO open ticket ('NO_TICKET')
          //    whose Inventory status timestamp started on or before cutoff
          const hasAnyUnclosedTicket = vehTickets.some((t) => t.CarStatusCode !== 'COMPLETE')
          if (
            !hasAnyUnclosedTicket &&
            veh.VehicleFallbackDateStr &&
            veh.VehicleFallbackDateStr <= cutoff
          ) {
            isVehicleInMaintAtCutoff = true
            isCurrentLiveCycle = true
          }
        }
      }

      if (!isVehicleInMaintAtCutoff) continue

      totalBacklogCars++
      totalBacklogTickets += Math.max(activeTicketsAtCutoff.length, 1)

      const allVehTicketIds =
        activeTicketsAtCutoff.length > 0
          ? activeTicketsAtCutoff.map((t) => t.MaintenanceItemID)
          : vehTickets.map((t) => t.MaintenanceItemID)
      const activeRepl = findReplacementAtDate(allVehTicketIds, cutoff)

      // Pick primary ticket (if any) matching MaintenanceTicketTree priority
      const sortedTickets = [...activeTicketsAtCutoff].sort((a, b) => {
        const aRepl = activeRepl?.MaintenanceItemID === a.MaintenanceItemID ? 1 : 0
        const bRepl = activeRepl?.MaintenanceItemID === b.MaintenanceItemID ? 1 : 0
        if (aRepl !== bRepl) return bRepl - aRepl

        const statusRank = (code: string | null) => {
          if (code === 'IN_MAINTENANCE' || code === 'WAITING_FOR_MAINTENANCE') return 1
          if (code === 'READY_PICKUP_MAINTENANCE' || code === 'GARAGE_COMPLETE') return 2
          return 3
        }
        const srDiff = statusRank(a.CarStatusCode) - statusRank(b.CarStatusCode)
        if (srDiff !== 0) return srDiff

        const aHeavy = a.CarCaseCode === 'DAMAGE_HEAVY' ? 1 : 0
        const bHeavy = b.CarCaseCode === 'DAMAGE_HEAVY' ? 1 : 0
        if (aHeavy !== bHeavy) return bHeavy - aHeavy

        return (a.EntryDateStr || '').localeCompare(b.EntryDateStr || '')
      })

      const primaryTicket = sortedTickets[0] || null
      const earliestEntry =
        activeTicketsAtCutoff.length > 0
          ? activeTicketsAtCutoff.reduce(
              (minD, t) => (t.EntryDateStr && t.EntryDateStr < minD ? t.EntryDateStr : minD),
              primaryTicket?.EntryDateStr || cutoff
            )
          : veh.VehicleFallbackDateStr || cutoff

      // Ownership classification: Inventory StatusType FIRST (when in current live cycle),
      // paired with Replacement & Contract history
      const activeContractNo = findActiveContractAtDate(
        veh.VinNo,
        primaryTicket?.TicketContractNo,
        primaryTicket?.DriverName,
        cutoff
      )
      const hasRepl = activeRepl !== null

      let hasContract = false
      if (hasRepl) {
        hasContract = true
      } else if (isCurrentLiveCycle && veh.CurrentStatusType) {
        if (veh.CurrentStatusType === 'ON_RENT_MAINTENANCE') {
          hasContract = true
        } else if (
          veh.CurrentStatusType === 'NEW_MAINTENANCE' ||
          veh.CurrentStatusType === 'USE_MAINTENANCE' ||
          veh.CurrentStatusType === 'REPLACEMENT_MAINTENANCE'
        ) {
          hasContract = false
        } else {
          // e.g. READY_PICKUP_MAINTENANCE -> check contract interval
          hasContract = activeContractNo !== null
        }
      } else {
        hasContract = activeContractNo !== null
      }

      let ownershipCode: OwnershipSegmentCode = 'NO_OWNER'
      if (hasRepl) {
        ownershipCode = 'CONTRACT_WITH_REPLACEMENT'
        withReplacement++
      } else if (hasContract) {
        ownershipCode = 'CONTRACT_NO_REPLACEMENT'
        contractWithoutReplacement++
      } else {
        ownershipCode = 'NO_OWNER'
        noOwner++
      }

      // Aging at cutoff
      const daysPending = daysBetweenIsoDates(earliestEntry, cutoff)
      sumBacklogAgeDays += daysPending
      const ageBucket = classifyDurationBucket(daysPending)
      if (ageBucket.code === 'D_0_7') backlogAging0to7++
      else if (ageBucket.code === 'D_8_14') backlogAging8to14++
      else if (ageBucket.code === 'D_15_30') backlogAging15to30++
      else backlogAgingOver30++

      // Damage Case
      if (primaryTicket?.CarCaseCode === 'DAMAGE_HEAVY') backlogHeavyCount++
      else if (primaryTicket?.CarCaseCode === 'DAMAGE_LIGHT') backlogLightCount++
      else backlogOtherCaseCount++

      // Insurance Company & Tier
      const insComp = resolveInsuranceCompany(
        primaryTicket?.InsuranceCode,
        veh.PolicyInsuranceCompany
      )
      const insTier = resolveInsuranceTierAtDate(
        veh,
        primaryTicket?.InsuranceCode,
        cutoff
      )

      insuranceByCompany[insComp.code] = (insuranceByCompany[insComp.code] || 0) + 1
      insuranceByTier[insTier.tierCode] = (insuranceByTier[insTier.tierCode] || 0) + 1

      companyTotals.set(insComp.code, (companyTotals.get(insComp.code) || 0) + 1)
      tierTotals.set(insTier.tierCode, (tierTotals.get(insTier.tierCode) || 0) + 1)

      const ctKey = `${insComp.code}__${insTier.tierCode}`
      const existingCell = crossTabMap.get(ctKey)
      if (existingCell) {
        existingCell.count++
      } else {
        crossTabMap.set(ctKey, {
          companyCode: insComp.code,
          companyLabel: insComp.label,
          tierCode: insTier.tierCode,
          tierLabel: insTier.tierLabel,
          count: 1,
        })
      }

      if (primaryTicket?.ClaimNumber) {
        hasClaimNumberCount++
      }

      const invSubLabel = isCurrentLiveCycle && veh.CurrentStatusType
        ? invSubStatusMap.get(veh.CurrentStatusType) || veh.CurrentStatusType
        : hasContract
          ? 'รถเช่าเข้าซ่อม (ย้อนหลัง)'
          : 'รถว่าง/ปรับสภาพเข้าซ่อม (ย้อนหลัง)'

      const tStatusLabel = primaryTicket?.CarStatusCode
        ? ticketStatusMap.get(primaryTicket.CarStatusCode) || primaryTicket.CarStatusCode
        : 'รอเปิดใบงานซ่อม (สถานะ Inventory = ซ่อม)'

      const actualCloseStr =
        primaryTicket?.CarStatusCode === 'COMPLETE' && primaryTicket.CloseDateStr
          ? primaryTicket.CloseDateStr
          : 'ยังอยู่ในสถานะซ่อม'

      backlogDetails.push({
        snapshotMonth: bucket.monthKey,
        snapshotLabel: bucket.fullLabel,
        cutoffDate: cutoff,
        ticketId: primaryTicket?.MaintenanceItemID ?? null,
        openTicketsOnCar: activeTicketsAtCutoff.length,
        registerNo: veh.RegisterNo || 'ไม่มีทะเบียน',
        vinNo: veh.VinNo || '-',
        model: veh.Model || 'ไม่ระบุ',
        inventoryProject: veh.InventoryProject || 'ไม่ระบุ',
        project: veh.Project || 'ไม่ระบุ',
        company: veh.DerivedCompany,
        inventorySubStatus: invSubLabel,
        ticketStatusLabel: tStatusLabel,
        ownershipCode,
        ownershipLabel: ownershipLabelOf(ownershipCode),
        hasContract,
        contractNo: activeContractNo || (hasContract ? 'ตามสถานะรถเช่า' : '-'),
        hasReplacement: hasRepl,
        replacementRegNo: activeRepl?.ReplacementRegNo || activeRepl?.ReplacementVin || '-',
        replacementStartDate: activeRepl?.StartDateStr || '-',
        insuranceCompanyCode: insComp.code,
        insuranceCompany: insComp.label,
        insuranceTierCode: insTier.tierCode,
        insuranceTier: insTier.tierLabel,
        insurancePolicyNo: insTier.policyNo,
        insuranceEndDate: veh.PolicyEndDateStr || '-',
        insuranceSource: insComp.source,
        claimNumber: primaryTicket?.ClaimNumber || '-',
        problemType: primaryTicket
          ? formatProblemLabel(primaryTicket.ProblemTypeCode)
          : 'รอเปิดใบงานซ่อม',
        damageCase: formatDamageLabel(primaryTicket?.CarCaseCode),
        faultParty: formatFaultLabel(primaryTicket?.FaultPartyCode),
        garageLocation: formatLocationLabel(
          primaryTicket?.ServiceLocationCode,
          veh.CurrentLocation
        ),
        entryDate: earliestEntry,
        actualFinishDate: actualCloseStr,
        daysPendingAtCutoff: daysPending,
        pendingAgeBucketCode: ageBucket.code,
        pendingAgeBucketLabel: ageBucket.label,
        issueTitle: (primaryTicket?.IssueTitle || 'รอดำเนินการเปิดใบงานซ่อม').slice(0, 220),
      })
    }

    // B) Completed repairs inside [bucket.monthStartDate .. cutoff] (deduplicated per vehicle)
    let completedTotalCars = 0
    let completedWithin7Days = 0
    let completed8To14Days = 0
    let completed15To30Days = 0
    let completedOver30Days = 0
    let sumCompletedDays = 0

    for (const veh of allVehicles) {
      const vehTickets = ticketsByVehicle.get(veh.InventoryItemID) || []
      const closedInMonth = vehTickets.filter((t) => {
        const effFinish = t.FinishDateStr || (t.CarStatusCode === 'COMPLETE' ? t.CloseDateStr : null)
        if (!effFinish || !t.EntryDateStr) return false
        const isDone =
          t.CarStatusCode === 'COMPLETE' ||
          t.CarStatusCode === 'READY_PICKUP_MAINTENANCE' ||
          t.CarStatusCode === 'GARAGE_COMPLETE'
        return isDone && effFinish >= bucket.monthStartDate && effFinish <= cutoff
      })

      if (closedInMonth.length === 0) continue

      completedTotalCars++
      const sortedComp = [...closedInMonth].sort((a, b) => {
        const fa = a.FinishDateStr || a.CloseDateStr || cutoff
        const fb = b.FinishDateStr || b.CloseDateStr || cutoff
        const da = daysBetweenIsoDates(a.EntryDateStr!, fa)
        const db = daysBetweenIsoDates(b.EntryDateStr!, fb)
        return db - da
      })
      const primary = sortedComp[0]
      const finishDate = primary.FinishDateStr || primary.CloseDateStr || cutoff
      const startDate = primary.EntryDateStr || finishDate
      const repairDays = daysBetweenIsoDates(startDate, finishDate)
      sumCompletedDays += repairDays

      const slaBucket = classifyDurationBucket(repairDays)
      if (slaBucket.code === 'D_0_7') completedWithin7Days++
      else if (slaBucket.code === 'D_8_14') completed8To14Days++
      else if (slaBucket.code === 'D_15_30') completed15To30Days++
      else completedOver30Days++

      const contractAtFinish =
        findActiveContractAtDate(veh.VinNo, primary.TicketContractNo, primary.DriverName, startDate) ||
        findActiveContractAtDate(veh.VinNo, primary.TicketContractNo, primary.DriverName, finishDate)
      const repls = replacementsByTicket.get(primary.MaintenanceItemID)
      const replUsed = repls && repls.length > 0 ? repls[0] : null
      const hasContract = contractAtFinish !== null || replUsed !== null
      const ownershipCode: OwnershipSegmentCode = replUsed
        ? 'CONTRACT_WITH_REPLACEMENT'
        : hasContract
          ? 'CONTRACT_NO_REPLACEMENT'
          : 'NO_OWNER'

      const insComp = resolveInsuranceCompany(
        primary.InsuranceCode,
        veh.PolicyInsuranceCompany
      )
      const insTier = resolveInsuranceTierAtDate(
        veh,
        primary.InsuranceCode,
        finishDate
      )

      completedDetails.push({
        completedMonth: bucket.monthKey,
        completedMonthLabel: bucket.shortLabel,
        ticketId: primary.MaintenanceItemID,
        registerNo: veh.RegisterNo || 'ไม่มีทะเบียน',
        vinNo: veh.VinNo || '-',
        model: veh.Model || 'ไม่ระบุ',
        inventoryProject: veh.InventoryProject || 'ไม่ระบุ',
        project: veh.Project || 'ไม่ระบุ',
        company: veh.DerivedCompany,
        ownershipLabel: ownershipLabelOf(ownershipCode),
        hasContract,
        contractNo: contractAtFinish || '-',
        hadReplacement: replUsed !== null,
        replacementRegNo: replUsed?.ReplacementRegNo || replUsed?.ReplacementVin || '-',
        insuranceCompany: insComp.label,
        insuranceTier: insTier.tierLabel,
        claimNumber: primary.ClaimNumber || '-',
        problemType: formatProblemLabel(primary.ProblemTypeCode),
        damageCase: formatDamageLabel(primary.CarCaseCode),
        garageLocation: formatLocationLabel(
          primary.ServiceLocationCode,
          veh.CurrentLocation
        ),
        startDate,
        finishDate,
        repairDays,
        slaBucketCode: slaBucket.code,
        slaBucketLabel: slaBucket.label,
        issueTitle: (primary.IssueTitle || '-').slice(0, 220),
      })
    }

    const sortedCrossTab = Array.from(crossTabMap.values()).sort(
      (a, b) => b.count - a.count
    )

    snapshots.push({
      monthKey: bucket.monthKey,
      shortLabel: bucket.shortLabel,
      fullLabel: bucket.fullLabel,
      cutoffDate: cutoff,
      monthStartDate: bucket.monthStartDate,
      isPartialCurrentMonth: bucket.isPartialCurrentMonth,
      totalBacklogCars,
      totalBacklogTickets,
      withContractTotal: withReplacement + contractWithoutReplacement,
      withReplacement,
      contractWithoutReplacement,
      noOwner,
      backlogAging0to7,
      backlogAging8to14,
      backlogAging15to30,
      backlogAgingOver30,
      avgBacklogAgeDays:
        totalBacklogCars > 0
          ? Math.round((sumBacklogAgeDays / totalBacklogCars) * 10) / 10
          : 0,
      backlogHeavyCount,
      backlogLightCount,
      backlogOtherCaseCount,
      insuranceByTier,
      insuranceByCompany,
      insuranceCrossTab: sortedCrossTab,
      hasClaimNumberCount,
      completedTotalCars,
      completedWithin7Days,
      completed8To14Days,
      completed15To30Days,
      completedOver30Days,
      avgCompletedRepairDays:
        completedTotalCars > 0
          ? Math.round((sumCompletedDays / completedTotalCars) * 10) / 10
          : 0,
    })
  }

  const allSeenTierCodes = [
    ...orderedTierCodes.filter((c) => (tierTotals.get(c) || 0) > 0),
    ...[TIER_NO_INSURANCE, TIER_UNSPECIFIED].filter((c) => (tierTotals.get(c) || 0) > 0),
  ]
  const uniqueTierCodes = Array.from(new Set(allSeenTierCodes))

  const insuranceTierOptions: SeriesLegendOption[] = uniqueTierCodes.map((code, idx) => ({
    code,
    label: tierLabelByCode.get(code) || code,
    color:
      code === TIER_NO_INSURANCE || code === TIER_UNSPECIFIED
        ? '#94a3b8'
        : TIER_COLOR_PALETTE[idx % (TIER_COLOR_PALETTE.length - 1)],
    totalCount: tierTotals.get(code) || 0,
  }))

  const sortedCompanyCodes = Array.from(companyTotals.entries())
    .filter(([, cnt]) => cnt > 0)
    .sort((a, b) => {
      if (a[0] === COMP_NONE) return 1
      if (b[0] === COMP_NONE) return -1
      return b[1] - a[1]
    })
    .map(([code]) => code)

  const insuranceCompanyOptions: SeriesLegendOption[] = sortedCompanyCodes.map((code, idx) => ({
    code,
    label: dynamicCompanyLabels.get(code) || code,
    color:
      code === COMP_NONE
        ? '#94a3b8'
        : COMPANY_COLOR_PALETTE[idx % (COMPANY_COLOR_PALETTE.length - 1)],
    totalCount: companyTotals.get(code) || 0,
  }))

  const latestSnapshot = snapshots[snapshots.length - 1]

  return {
    filters,
    periodRangeLabel:
      buckets.length > 0
        ? `${buckets[0].fullLabel} – ${buckets[buckets.length - 1].fullLabel}`
        : '',
    snapshots,
    insuranceTierOptions,
    insuranceCompanyOptions,
    latestCrossTab: latestSnapshot?.insuranceCrossTab ?? [],
    backlogDetails,
    completedDetails,
    replacementFleetRaw,
    fetchedAt: new Date().toISOString(),
    mockMode: false,
  }
}

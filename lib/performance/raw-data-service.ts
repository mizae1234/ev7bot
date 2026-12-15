import { sql } from '@/lib/mssql'
import { env } from '@/lib/env'
import { RAW_DATASET_DEFINITIONS } from './chart-configs'
import { getBangkokTodayParts, getMondayBucketKey, getMonthBucketKey } from './date-buckets'
import { getMaintenanceBacklogTrendReport } from './maintenance-backlog-service'
import { bindInventoryFilters, derivedCompanyExpr, getPerformanceDbPool } from './performance-service'
import { buildMockReplacementRawTable, fetchReplacementFleetRawTable } from './replacement-raw-service'
import type {
  CompanyFilter,
  RawDataExportResponse,
  RawDatasetKey,
  RawTablePayload,
} from './types'

export interface RawQueryOptions {
  datasets: RawDatasetKey[]
  startDate: string
  endDate: string
  company: CompanyFilter
  project: string
  model: string
}

/**
 * PDPA Masking Rule (AGENTS.md): Show ONLY first name on any web output / export.
 */
function maskFirstNameOnly(raw?: string | null): string {
  if (!raw) return '-'
  const trimmed = raw.trim()
  if (!trimmed) return '-'
  if (trimmed === 'รถใหม่ยังไม่มีเจ้าของ' || trimmed === 'รถทดแทน') return trimmed
  if (trimmed.includes('@')) return trimmed.split('@')[0]
  const parts = trimmed.split(/\s+/)
  if (parts.length === 0) return '-'
  if (parts[0] === 'คุณ' && parts.length > 1) {
    return `คุณ${parts[1]}`
  }
  return parts[0]
}

function weekStartFromDateStr(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr.length < 10) return ''
  return getMondayBucketKey(dateStr.slice(0, 10))
}

function monthFromDateStr(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr.length < 7) return ''
  return getMonthBucketKey(dateStr.slice(0, 10))
}

function buildMockRawData(opts: RawQueryOptions): RawDataExportResponse {
  const defMap = new Map(RAW_DATASET_DEFINITIONS.map((d) => [d.key, d]))
  const tables: RawTablePayload[] = opts.datasets.map((key) => {
    const def = defMap.get(key)!
    if (key === 'deliveries') {
      const rows = [
        ['2026-11-15', '2026-11', '2026-11-09', '2026-11-15', 'CNT-2026-001', 'รถใหม่ (ONRENT_NEW)', 'ทอ-1234', 'LNADHAB38R1E00001', 'Y Plus 490 Premium', 'EV7', 'EV7', 'ตรงเวลา', 'คุณสมชาย'],
        ['2026-11-18', '2026-11', '2026-11-16', '2026-11-17', 'CNT-2026-002', 'รถมือสอง (ONRENT_USE)', 'ทอ-5678', 'LNADHAB38R1E00002', 'AION ES', 'Line Man', 'EV7', 'ล่าช้า', 'คุณวิชัย'],
      ]
      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: ['Release_Date', 'Month_Key', 'Week_Monday', 'Expected_Release_Date', 'Contract_No', 'Rent_Type', 'Register_No', 'VIN', 'Model', 'Project', 'Company', 'Punctuality', 'Customer_First_Name'],
        rows,
        totalRows: rows.length,
      }
    }
    if (key === 'returns_repossess') {
      const rows = [
        ['รับคืนรถปกติ', '2026-11-20', '2026-11', '2026-11-16', 'ทอ-4321', 'LNADHAB38R1E00003', 'AION ES', 'EV7', 'EV7', 'ครบกำหนดสัญญา', 84500, 'EV7 Yard พระประแดง'],
        ['ยึดรถคืน (Repossess)', '2026-11-22', '2026-11', '2026-11-16', 'ทอ-8765', 'LNADHAB38R1E00004', 'Y Plus 490 Premium', 'Grab', 'EV7', 'ยึดรถคืนตามสัญญา', null, 'สมุทรปราการ'],
      ]
      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: ['Event_Category', 'Event_Date', 'Month_Key', 'Week_Monday', 'Register_No', 'VIN', 'Model', 'Project', 'Company', 'Reason_Detail', 'Mileage_KM', 'Location'],
        rows,
        totalRows: rows.length,
      }
    }
    if (key === 'maintenance') {
      const rows = [
        [11201, '2026-11-10', '2026-11', '2026-11-09', '2026-11-11', '2026-11-18', '2026-11', 7, 'ทอ-9988', 'LNADHAB38R1E00005', 'AION ES', 'Line Man', 'EV7', 'COMPLETE', 'ซ่อมเสร็จ', 'อุบัติเหตุ', 'เคสซ่อมเบา', 'คู่กรณี', 'ไอแคร์ประกันภัย', 'Aion ศาลายา', 'กันชนหน้าบุบ', 'ทอ-7700', '2026-11-11', '2026-11-18'],
      ]
      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: ['Ticket_ID', 'Report_Date', 'Report_Month', 'Report_Week_Monday', 'Start_Date', 'Finish_Date', 'Finish_Month', 'Repair_Days', 'Register_No', 'VIN', 'Model', 'Project', 'Company', 'Status_Code', 'Status_Name', 'Problem_Type', 'Damage_Case', 'Fault_Party', 'Insurance_Company', 'Service_Location', 'Issue_Title', 'Replacement_RegNo', 'Replacement_Start', 'Replacement_Return'],
        rows,
        totalRows: rows.length,
      }
    }
    if (key === 'maintenance_eom_backlog') {
      const rows = [
        ['2026-11', 'สิ้นเดือน พฤศจิกายน 2569', '2026-11-30', 11201, 'ทอ-9988', 'LNADHAB38R1E00005', 'AION ES', 'Line Man', 'EV7', 'มีสัญญา (มีรถทดแทน)', 'มีสัญญา', 'CNT-2026-102', 'มีรถทดแทน', 'ทอ-7700', 'ไอแคร์ประกันภัย', 'ประกันภัยชั้น 1', 'ME2600918', 'อุบัติเหตุ', 'เคสซ่อมหนัก', 'Aion ศาลายา', '2026-11-10', 'ยังค้างซ่อม', 20, '15–30 วัน (ภายใน 30 วัน)', 'กันชนหน้าบุบ'],
      ]
      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: ['Snapshot_Month', 'Snapshot_Label', 'Cutoff_Date', 'Ticket_ID', 'Register_No', 'VIN', 'Model', 'Project', 'Company', 'Ownership_Segment', 'Has_Contract', 'Contract_No', 'Has_Replacement', 'Replacement_RegNo', 'Insurance_Company', 'Insurance_Tier', 'Claim_Number', 'Problem_Type', 'Damage_Case', 'Garage_Location', 'Entry_Date', 'Actual_Finish_Date', 'Days_Pending_At_EOM', 'Pending_Age_Bucket', 'Issue_Title'],
        rows,
        totalRows: rows.length,
      }
    }
    if (key === 'replacements_all') {
      return buildMockReplacementRawTable()
    }
    if (key === 'policies_tax') {
      const rows = [
        ['ทอ-1234', 'LNADHAB38R1E00001', 'Y Plus 490 Premium', 'EV7', 'EV7', 'ON_RENT', 'ON_RENT', 'PLMV-88991', 'ชั้น 1', 'ไอแคร์ประกันภัย', '2026-01-15', '2027-01-15', 'ACTIVE', 46, 'PLMC-88991', 'ไอแคร์ประกันภัย', '2027-01-15', 'ACTIVE', 46, '2027-02-20', 'ACTIVE', 82, '2027-03-10', 'ACTIVE', 100],
      ]
      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: ['Register_No', 'VIN', 'Model', 'Project', 'Company', 'Vehicle_Status', 'Vehicle_SubStatus', 'Insurance_Policy_No', 'Insurance_Type', 'Insurance_Company', 'Insurance_Start', 'Insurance_End', 'Insurance_Status', 'Insurance_Days_Left', 'Act_Policy_No', 'Act_Company', 'Act_End', 'Act_Status', 'Act_Days_Left', 'Vehicle_Tax_End', 'Vehicle_Tax_Status', 'Vehicle_Tax_Days_Left', 'Meter_Tax_End', 'Meter_Tax_Status', 'Meter_Tax_Days_Left'],
        rows,
        totalRows: rows.length,
      }
    }
    const rows = [
      ['2026-11-15', '2026-11', '2026-11-09', 'EV7', 5, 12, 3, 20],
    ]
    return {
      dataset: key,
      sheetName: def.sheetName,
      title: def.label,
      columns: ['Plan_Date', 'Month_Key', 'Week_Monday', 'Project', 'Plan_ES', 'Plan_Y490', 'Plan_Y410', 'Plan_Total'],
      rows,
      totalRows: rows.length,
    }
  })

  return {
    startDate: opts.startDate,
    endDate: opts.endDate,
    company: opts.company,
    project: opts.project,
    model: opts.model,
    tables,
    generatedAt: new Date().toISOString(),
    mockMode: true,
  }
}

function computeDocStatus(endDateStr: string | null, todayStr: string): { status: string; daysLeft: number | null } {
  if (!endDateStr) return { status: 'MISSING', daysLeft: null }
  const endMs = Date.parse(`${endDateStr}T00:00:00Z`)
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`)
  if (isNaN(endMs) || isNaN(todayMs)) return { status: 'MISSING', daysLeft: null }

  const daysLeft = Math.round((endMs - todayMs) / 86400000)
  if (daysLeft < 0) return { status: 'EXPIRED', daysLeft }
  if (daysLeft <= 30) return { status: 'EXPIRING_30D', daysLeft }
  if (daysLeft <= 60) return { status: 'EXPIRING_60D', daysLeft }
  return { status: 'ACTIVE', daysLeft }
}

export async function getRawPerformanceDatasets(
  opts: RawQueryOptions
): Promise<RawDataExportResponse> {
  if (env.MOCK_MODE) {
    return buildMockRawData(opts)
  }

  const pool = await getPerformanceDbPool()
  if (!pool) {
    return buildMockRawData(opts)
  }

  const todayStr = getBangkokTodayParts().dateStr
  const rangeStartStr = `${opts.startDate} 00:00:00`
  const rangeEndStr = `${opts.endDate} 23:59:59`
  const defMap = new Map(RAW_DATASET_DEFINITIONS.map((d) => [d.key, d]))

  const tasks = opts.datasets.map(async (key): Promise<RawTablePayload> => {
    const def = defMap.get(key)!

    // 1. Raw Deliveries
    if (key === 'deliveries') {
      const req = pool.request()
      req.input('startDate', sql.VarChar(19), rangeStartStr)
      req.input('endDate', sql.VarChar(19), rangeEndStr)
      const invWhere = bindInventoryFilters(req, 'i', opts)

      const res = await req.query(`
        SELECT
          CONVERT(VARCHAR(10), r.ReleaseDate, 23) AS releaseDate,
          CONVERT(VARCHAR(10), r.ExpectedReleaseDate, 23) AS expectedDate,
          ISNULL(r.ContractNo, '') AS contractNo,
          ISNULL(r.RentType, 'ONRENT_NEW') AS rentType,
          COALESCE(NULLIF(LTRIM(RTRIM(r.RegisterNo)), ''), NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), N'รถใหม่') AS registerNo,
          ISNULL(r.VinNo, ISNULL(i.VinNo, '')) AS vinNo,
          ISNULL(LTRIM(RTRIM(i.Model)), N'ไม่ระบุ') AS model,
          ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS inventoryProject,
          ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS project,
          ${derivedCompanyExpr('i')} AS company,
          r.FirstName AS customerFirstName
        FROM dbo.View_AccumarateReleaseCar r
        LEFT JOIN dbo.EV_InventoryItem i ON r.InventoryItemID = i.InventoryItemID
        WHERE r.IsActive = 1
          AND r.ReleaseDate IS NOT NULL
          AND r.ReleaseDate >= @startDate AND r.ReleaseDate <= @endDate
          ${invWhere}
        ORDER BY r.ReleaseDate DESC
      `)

      const rows = (res.recordset as Array<{
        releaseDate: string | null
        expectedDate: string | null
        contractNo: string
        rentType: string
        registerNo: string
        vinNo: string
        model: string
        inventoryProject: string
        project: string
        company: string
        customerFirstName: string | null
      }>).map((r) => {
        const rel = r.releaseDate || ''
        const exp = r.expectedDate || ''
        const punctuality =
          !exp || !rel ? 'ไม่ระบุวันนัด' : rel <= exp ? 'ตรงเวลา' : 'ล่าช้ากว่านัด'
        const rentTypeLabel =
          r.rentType === 'ONRENT_USE' ? 'รถมือสอง (ONRENT_USE)' : 'รถใหม่ (ONRENT_NEW)'

        return [
          rel,
          monthFromDateStr(rel),
          weekStartFromDateStr(rel),
          exp,
          r.contractNo || '-',
          rentTypeLabel,
          r.registerNo,
          r.vinNo,
          r.model,
          r.inventoryProject,
          r.project,
          r.company,
          punctuality,
          maskFirstNameOnly(r.customerFirstName),
        ]
      })

      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: [
          'Release_Date',
          'Month_Key',
          'Week_Monday',
          'Expected_Release_Date',
          'Contract_No',
          'Rent_Type',
          'Register_No',
          'VIN',
          'Model',
          'Project',
          'Project_Type',
          'Company',
          'Punctuality',
          'Customer_First_Name',
        ],
        rows,
        totalRows: rows.length,
      }
    }

    // 2. Raw Returns & Repossessions
    if (key === 'returns_repossess') {
      const req = pool.request()
      req.input('startDate', sql.VarChar(19), rangeStartStr)
      req.input('endDate', sql.VarChar(19), rangeEndStr)
      const invWhere = bindInventoryFilters(req, 'i', opts)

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
        SELECT * FROM (
          SELECT
            CASE WHEN v.ReturnType = N'รถเวียนคืน Lineman' THEN N'รถเวียนคนขับ (Line Man)' ELSE N'รับคืนรถปกติ (เลิกสัญญา)' END AS eventCategory,
            CONVERT(VARCHAR(10), v.ReturnDate, 23) AS eventDate,
            COALESCE(NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), N'ไม่ระบุ') AS registerNo,
            ISNULL(v.VinNo, '') AS vinNo,
            ISNULL(LTRIM(RTRIM(i.Model)), N'ไม่ระบุ') AS model,
            ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS inventoryProject,
            ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS project,
            ${derivedCompanyExpr('i')} AS company,
            COALESCE(
              NULLIF(LTRIM(RTRIM(v.ReturnReasonName)), ''),
              rs.DescriptionStatus,
              rs.StatusName,
              CASE WHEN v.ReturnType = N'รถเวียนคืน Lineman' OR v.RemarkForReturnCar LIKE '%Auto-return%' THEN N'เวียนคนขับใหม่ (Line Man)' ELSE NULL END,
              N'ไม่ระบุเหตุผล'
            ) AS reasonDetail,
            ri.Mileage AS mileageKm,
            ISNULL(ri.ParkLocation, '-') AS locationName
          FROM dbo.View_AccumarateReturnItem v
          LEFT JOIN dbo.EV_ReturnItem ri ON v.ReturnItemID = ri.ReturnItemID
          LEFT JOIN RankedInsp insp
            ON (v.ReturnItemID = insp.ReturnItemID OR (insp.ReturnItemID IS NULL AND v.VinNo = insp.VinNo))
            AND insp.rn = 1
          LEFT JOIN dbo.EV_MsSubStatus rs ON insp.ReturnReason = rs.StatusCode
          OUTER APPLY (
            SELECT TOP 1 RegisterNo, Status, StatusType, Project, ProjectType, Model, Company
            FROM dbo.EV_InventoryItem inv
            WHERE inv.VinNo = v.VinNo AND inv.IsActive = 1
          ) i
          WHERE v.ReturnIsActive = 1
            AND v.ReturnDate IS NOT NULL
            AND v.ReturnDate >= @startDate AND v.ReturnDate <= @endDate
            ${invWhere}

          UNION ALL

          SELECT
            N'ยึดรถคืน (Repossess)' AS eventCategory,
            CONVERT(VARCHAR(10), rp.RepossessDate, 23) AS eventDate,
            COALESCE(NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), N'ไม่ระบุ') AS registerNo,
            ISNULL(rp.VinNo, '') AS vinNo,
            ISNULL(LTRIM(RTRIM(i.Model)), N'ไม่ระบุ') AS model,
            ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS inventoryProject,
            ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS project,
            ${derivedCompanyExpr('i')} AS company,
            ISNULL(NULLIF(LTRIM(RTRIM(rp.Remark)), ''), N'ยึดรถคืนตามสัญญา') AS reasonDetail,
            CAST(NULL AS INT) AS mileageKm,
            ISNULL(NULLIF(LTRIM(RTRIM(rp.RepossessLocation)), ''), '-') AS locationName
          FROM dbo.EV_VehicleRepossess rp
          LEFT JOIN dbo.EV_InventoryItem i ON rp.VinNo = i.VinNo AND i.IsActive = 1
          WHERE rp.IsActive = 1
            AND rp.RepossessDate IS NOT NULL
            AND rp.RepossessDate >= @startDate AND rp.RepossessDate <= @endDate
            ${invWhere}
        ) combined
        ORDER BY eventDate DESC
      `)

      const rows = (res.recordset as Array<{
        eventCategory: string
        eventDate: string | null
        registerNo: string
        vinNo: string
        model: string
        inventoryProject: string
        project: string
        company: string
        reasonDetail: string
        mileageKm: number | null
        locationName: string
      }>).map((r) => {
        const dt = r.eventDate || ''
        return [
          r.eventCategory,
          dt,
          monthFromDateStr(dt),
          weekStartFromDateStr(dt),
          r.registerNo,
          r.vinNo,
          r.model,
          r.inventoryProject,
          r.project,
          r.company,
          r.reasonDetail,
          r.mileageKm,
          r.locationName,
        ]
      })

      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: [
          'Event_Category',
          'Event_Date',
          'Month_Key',
          'Week_Monday',
          'Register_No',
          'VIN',
          'Model',
          'Project',
          'Project_Type',
          'Company',
          'Reason_Detail',
          'Mileage_KM',
          'Location',
        ],
        rows,
        totalRows: rows.length,
      }
    }

    // 3. Raw Maintenance & Replacement
    if (key === 'maintenance') {
      const req = pool.request()
      req.input('startDate', sql.VarChar(19), rangeStartStr)
      req.input('endDate', sql.VarChar(19), rangeEndStr)
      const invWhere = bindInventoryFilters(req, 'i', opts)
      const finishExpr = `COALESCE(m.MaintenanceFinishDate, m.MaintenanceReturnDate)`

      const res = await req.query(`
        SELECT
          m.MaintenanceItemID AS ticketId,
          CONVERT(VARCHAR(10), m.ReportDate, 23) AS reportDate,
          CONVERT(VARCHAR(10), m.MaintenanceStartDate, 23) AS startDate,
          CONVERT(VARCHAR(10), ${finishExpr}, 23) AS finishDate,
          CASE
            WHEN COALESCE(m.MaintenanceStartDate, m.ReportDate) IS NOT NULL AND ${finishExpr} IS NOT NULL
              THEN DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), ${finishExpr})
            WHEN COALESCE(m.MaintenanceStartDate, m.ReportDate) IS NOT NULL AND m.CarStatusCode <> 'COMPLETE'
              THEN DATEDIFF(day, COALESCE(m.MaintenanceStartDate, m.ReportDate), GETDATE())
            ELSE NULL
          END AS repairDays,
          COALESCE(NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), NULLIF(LTRIM(RTRIM(m.RegisterNo)), ''), N'รถใหม่') AS registerNo,
          COALESCE(m.VinNo, i.VinNo, '') AS vinNo,
          ISNULL(LTRIM(RTRIM(i.Model)), N'ไม่ระบุ') AS model,
          ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS inventoryProject,
          ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS project,
          ${derivedCompanyExpr('i')} AS company,
          ISNULL(m.CarStatusCode, '') AS statusCode,
          COALESCE(statSub.StatusName, m.CarStatusCode, '-') AS statusName,
          COALESCE(probSub.StatusName, NULLIF(LTRIM(RTRIM(m.ProblemTypeCode)), ''), N'ไม่ระบุ') AS problemType,
          COALESCE(caseSub.StatusName, NULLIF(LTRIM(RTRIM(m.CarCaseCode)), ''), N'ไม่ระบุ') AS damageCase,
          COALESCE(faultSub.StatusName, NULLIF(LTRIM(RTRIM(m.FaultPartyCode)), ''), N'ไม่ระบุ') AS faultParty,
          COALESCE(insSub.StatusName, NULLIF(LTRIM(RTRIM(m.InsuranceCode)), ''), N'-') AS insuranceName,
          COALESCE(locSub.StatusName, NULLIF(LTRIM(RTRIM(m.ServiceLocationCode)), ''), N'ไม่ระบุอู่') AS locationName,
          ISNULL(m.IssueTitle, '-') AS issueTitle,
          repInfo.replRegNo,
          repInfo.replProject,
          repInfo.replStartDate,
          repInfo.replReturnDate
        FROM dbo.EV_MaintenanceItem m
        LEFT JOIN dbo.EV_InventoryItem i ON m.InventoryItemID = i.InventoryItemID
        LEFT JOIN dbo.EV_MsSubStatus statSub
          ON m.CarStatusCode = statSub.StatusCode
          AND statSub.Type IN ('MAINTENANCE_CAR_STATUS', 'STATUS_TYPE_MAINTENANCE')
          AND statSub.IsActive = 1
        LEFT JOIN dbo.EV_MsSubStatus probSub
          ON LTRIM(RTRIM(m.ProblemTypeCode)) = probSub.StatusCode
          AND probSub.Type = 'MAINTENANCE_PROBLEM_TYPE'
          AND probSub.IsActive = 1
        LEFT JOIN dbo.EV_MsSubStatus caseSub
          ON m.CarCaseCode = caseSub.StatusCode
          AND caseSub.Type = 'DAMAGE'
          AND caseSub.IsActive = 1
        LEFT JOIN dbo.EV_MsSubStatus faultSub
          ON m.FaultPartyCode = faultSub.StatusCode
          AND faultSub.Type = 'FAULT_PARTY'
          AND faultSub.IsActive = 1
        LEFT JOIN dbo.EV_MsSubStatus insSub
          ON m.InsuranceCode = insSub.StatusCode
          AND insSub.Type = 'INSURANCE'
          AND insSub.IsActive = 1
        LEFT JOIN dbo.EV_MsSubStatus locSub
          ON LTRIM(RTRIM(m.ServiceLocationCode)) = locSub.StatusCode
          AND locSub.Type = 'LOCATION'
          AND locSub.IsActive = 1
        OUTER APPLY (
          SELECT TOP 1
            COALESCE(ri.RegisterNo, rp.VinNo) AS replRegNo,
            NULLIF(LTRIM(RTRIM(ri.Project)), '') AS replProject,
            CONVERT(VARCHAR(10), rp.ReplacementStartDate, 23) AS replStartDate,
            CONVERT(VARCHAR(10), rp.ReplacementReturnDate, 23) AS replReturnDate
          FROM dbo.EV_ReplacementItem rp
          LEFT JOIN dbo.EV_InventoryItem ri ON rp.VinNo = ri.VinNo AND ri.IsActive = 1
          WHERE rp.MaintenanceItemID = m.MaintenanceItemID AND rp.IsActive = 1
          ORDER BY rp.ReplacementItemID DESC
        ) repInfo
        WHERE (m.IsActive = 1 OR ${finishExpr} IS NOT NULL)
          AND (
            (m.ReportDate >= @startDate AND m.ReportDate <= @endDate)
            OR (${finishExpr} >= @startDate AND ${finishExpr} <= @endDate)
          )
          ${invWhere}
        ORDER BY COALESCE(m.ReportDate, ${finishExpr}) DESC, m.MaintenanceItemID DESC
      `)

      const rows = (res.recordset as Array<{
        ticketId: number
        reportDate: string | null
        startDate: string | null
        finishDate: string | null
        repairDays: number | null
        registerNo: string
        vinNo: string
        model: string
        inventoryProject: string
        project: string
        company: string
        statusCode: string
        statusName: string
        problemType: string
        damageCase: string
        faultParty: string
        insuranceName: string
        locationName: string
        issueTitle: string
        replRegNo: string | null
        replProject: string | null
        replStartDate: string | null
        replReturnDate: string | null
      }>).map((r) => [
        r.ticketId,
        r.reportDate || '',
        monthFromDateStr(r.reportDate),
        weekStartFromDateStr(r.reportDate),
        r.startDate || '',
        r.finishDate || '',
        monthFromDateStr(r.finishDate),
        r.repairDays !== null ? Math.max(0, r.repairDays) : null,
        r.registerNo,
        r.vinNo,
        r.model,
        r.inventoryProject,
        r.project,
        r.company,
        r.statusCode,
        r.statusName,
        r.problemType,
        r.damageCase,
        r.faultParty,
        r.insuranceName,
        r.locationName,
        r.issueTitle,
        r.replRegNo || '',
        r.replProject || '',
        r.replStartDate || '',
        r.replReturnDate || '',
      ])

      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: [
          'Ticket_ID',
          'Report_Date',
          'Report_Month',
          'Report_Week_Monday',
          'Start_Date',
          'Finish_Date',
          'Finish_Month',
          'Repair_Days',
          'Register_No',
          'VIN',
          'Model',
          'Project',
          'Project_Type',
          'Company',
          'Status_Code',
          'Status_Name',
          'Problem_Type',
          'Damage_Case',
          'Fault_Party',
          'Insurance_Company',
          'Service_Location',
          'Issue_Title',
          'Replacement_RegNo',
          'Replacement_Project',
          'Replacement_Start',
          'Replacement_Return',
        ],
        rows,
        totalRows: rows.length,
      }
    }

    // 4. Raw Policies, Compulsory Act & Taxes (Full Fleet Snapshot)
    if (key === 'policies_tax') {
      const req = pool.request()
      const invWhere = bindInventoryFilters(req, 'i', opts)

      const res = await req.query(`
        SELECT
          COALESCE(NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), N'รถใหม่') AS registerNo,
          ISNULL(i.VinNo, '') AS vinNo,
          ISNULL(LTRIM(RTRIM(i.Model)), N'ไม่ระบุ') AS model,
          ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS inventoryProject,
          ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS project,
          ${derivedCompanyExpr('i')} AS company,
          ISNULL(i.Status, '') AS vehicleStatus,
          ISNULL(i.StatusType, '') AS vehicleSubStatus,
          ISNULL(p.InsurancePolicyNo, '') AS insPolicyNo,
          COALESCE(mt.TypeName, p.InsuranceType, '') AS insType,
          ISNULL(p.InsuranceCompany, '') AS insCompany,
          CONVERT(VARCHAR(10), p.InsuranceStartDate, 23) AS insStart,
          CONVERT(VARCHAR(10), p.InsuranceEndDate, 23) AS insEnd,
          ISNULL(p.ActPolicyNo, '') AS actPolicyNo,
          ISNULL(p.ActCompany, '') AS actCompany,
          CONVERT(VARCHAR(10), p.ActEndDate, 23) AS actEnd,
          CONVERT(VARCHAR(10), p.VehicleTaxEndDate, 23) AS taxEnd,
          CONVERT(VARCHAR(10), p.MeterTaxEndDate, 23) AS meterEnd
        FROM dbo.EV_InventoryItem i
        LEFT JOIN dbo.EV_Policy p ON i.VinNo = p.VinNo AND p.IsActive = 1
        LEFT JOIN dbo.EV_MsInsuranceType mt ON p.InsuranceType = mt.TypeCode
        WHERE i.IsActive = 1 ${invWhere}
        ORDER BY i.RegisterNo ASC, i.VinNo ASC
      `)

      const rows = (res.recordset as Array<{
        registerNo: string
        vinNo: string
        model: string
        inventoryProject: string
        project: string
        company: string
        vehicleStatus: string
        vehicleSubStatus: string
        insPolicyNo: string
        insType: string
        insCompany: string
        insStart: string | null
        insEnd: string | null
        actPolicyNo: string
        actCompany: string
        actEnd: string | null
        taxEnd: string | null
        meterEnd: string | null
      }>).map((r) => {
        const insCalc = computeDocStatus(r.insEnd, todayStr)
        const actCalc = computeDocStatus(r.actEnd, todayStr)
        const taxCalc = computeDocStatus(r.taxEnd, todayStr)
        const meterCalc = computeDocStatus(r.meterEnd, todayStr)

        return [
          r.registerNo,
          r.vinNo,
          r.model,
          r.inventoryProject,
          r.project,
          r.company,
          r.vehicleStatus,
          r.vehicleSubStatus,
          r.insPolicyNo,
          r.insType,
          r.insCompany,
          r.insStart || '',
          r.insEnd || '',
          insCalc.status,
          insCalc.daysLeft,
          r.actPolicyNo,
          r.actCompany,
          r.actEnd || '',
          actCalc.status,
          actCalc.daysLeft,
          r.taxEnd || '',
          taxCalc.status,
          taxCalc.daysLeft,
          r.meterEnd || '',
          meterCalc.status,
          meterCalc.daysLeft,
        ]
      })

      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: [
          'Register_No',
          'VIN',
          'Model',
          'Project',
          'Project_Type',
          'Company',
          'Vehicle_Status',
          'Vehicle_SubStatus',
          'Insurance_Policy_No',
          'Insurance_Type',
          'Insurance_Company',
          'Insurance_Start',
          'Insurance_End',
          'Insurance_Status',
          'Insurance_Days_Left',
          'Act_Policy_No',
          'Act_Company',
          'Act_End',
          'Act_Status',
          'Act_Days_Left',
          'Vehicle_Tax_End',
          'Vehicle_Tax_Status',
          'Vehicle_Tax_Days_Left',
          'Meter_Tax_End',
          'Meter_Tax_Status',
          'Meter_Tax_Days_Left',
        ],
        rows,
        totalRows: rows.length,
      }
    }

    if (key === 'replacements_all') {
      return fetchReplacementFleetRawTable({
        company: opts.company,
        project: opts.project,
        model: opts.model,
      })
    }

    if (key === 'maintenance_eom_backlog') {
      const backlogReport = await getMaintenanceBacklogTrendReport({
        months: 6,
        includeCurrentMonth: false,
        company: opts.company,
        project: opts.project,
        model: opts.model,
      })

      const rows = backlogReport.backlogDetails.map((r) => [
        r.snapshotMonth,
        r.snapshotLabel,
        r.cutoffDate,
        r.ticketId ?? '-',
        r.registerNo,
        r.vinNo,
        r.model,
        r.inventoryProject,
        r.project,
        r.company,
        r.ownershipLabel,
        r.hasContract ? 'มีสัญญา' : 'ไม่มีสัญญา',
        r.contractNo,
        r.hasReplacement ? 'มีรถทดแทน' : 'ไม่มีรถทดแทน',
        r.replacementRegNo,
        r.insuranceCompany,
        r.insuranceTier,
        r.claimNumber,
        r.problemType,
        r.damageCase,
        r.garageLocation,
        r.entryDate,
        r.actualFinishDate,
        r.daysPendingAtCutoff,
        r.pendingAgeBucketLabel,
        r.issueTitle,
      ])

      return {
        dataset: key,
        sheetName: def.sheetName,
        title: def.label,
        columns: [
          'Snapshot_Month',
          'Snapshot_Label',
          'Cutoff_Date',
          'Ticket_ID',
          'Register_No',
          'VIN',
          'Model',
          'Project',
          'Project_Type',
          'Company',
          'Ownership_Segment',
          'Has_Contract',
          'Contract_No',
          'Has_Replacement',
          'Replacement_RegNo',
          'Insurance_Company',
          'Insurance_Tier',
          'Claim_Number',
          'Problem_Type',
          'Damage_Case',
          'Garage_Location',
          'Entry_Date',
          'Actual_Finish_Date',
          'Days_Pending_At_EOM',
          'Pending_Age_Bucket',
          'Issue_Title',
        ],
        rows,
        totalRows: rows.length,
      }
    }

    // 5. Raw Delivery Plan
    const req = pool.request()
    req.input('startDate', sql.VarChar(19), rangeStartStr)
    req.input('endDate', sql.VarChar(19), rangeEndStr)
    let projClause = ''
    if (opts.project && opts.project !== 'ALL') {
      req.input('projPlan', sql.NVarChar(100), opts.project)
      projClause = ` AND LTRIM(RTRIM(ISNULL(ProjectType, ''))) = @projPlan`
    }

    const res = await req.query(`
      SELECT
        CONVERT(VARCHAR(10), PlanDate, 23) AS planDate,
        ISNULL(LTRIM(RTRIM(ProjectType)), N'ไม่ระบุ') AS project,
        ISNULL(ES_Count, 0) AS esCount,
        ISNULL(Y490_Count, 0) AS y490Count,
        ISNULL(Y410_Count, 0) AS y410Count,
        ISNULL(ES_Count, 0) + ISNULL(Y490_Count, 0) + ISNULL(Y410_Count, 0) AS totalPlan
      FROM dbo.EV_DeliveryPlan
      WHERE PlanDate >= @startDate AND PlanDate <= @endDate ${projClause}
      ORDER BY PlanDate ASC, ProjectType ASC
    `)

    const rows = (res.recordset as Array<{
      planDate: string | null
      project: string
      esCount: number
      y490Count: number
      y410Count: number
      totalPlan: number
    }>).map((r) => {
      const dt = r.planDate || ''
      return [
        dt,
        monthFromDateStr(dt),
        weekStartFromDateStr(dt),
        r.project,
        Number(r.esCount || 0),
        Number(r.y490Count || 0),
        Number(r.y410Count || 0),
        Number(r.totalPlan || 0),
      ]
    })

    return {
      dataset: key,
      sheetName: def.sheetName,
      title: def.label,
      columns: [
        'Plan_Date',
        'Month_Key',
        'Week_Monday',
        'Project',
        'Plan_ES',
        'Plan_Y490',
        'Plan_Y410',
        'Plan_Total',
      ],
      rows,
      totalRows: rows.length,
    }
  })

  const tables = await Promise.all(tasks)

  return {
    startDate: opts.startDate,
    endDate: opts.endDate,
    company: opts.company,
    project: opts.project,
    model: opts.model,
    tables,
    generatedAt: new Date().toISOString(),
    mockMode: false,
  }
}

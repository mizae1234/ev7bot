import { env } from '@/lib/env'
import { getBangkokTodayParts } from './date-buckets'
import { bindInventoryFilters, derivedCompanyExpr, getPerformanceDbPool } from './performance-service'
import type { CompanyFilter, RawCellValue, RawTablePayload } from './types'

export const REPLACEMENT_RAW_COLUMNS: string[] = [
  'Fleet_Scope',
  'Availability_Group',
  'Report_Project',
  'Repl_Register_No',
  'Repl_VIN',
  'Repl_Model',
  'Repl_Inventory_Project',
  'Repl_Inventory_Project_Type',
  'Repl_Company',
  'Repl_Inventory_Status',
  'Repl_Inventory_SubStatus',
  'Repl_Location',
  'Is_Reserved',
  'Reserved_For_Project',
  'Reserved_Quota_Type',
  'Reserved_Remark',
  'Reserved_Release_Date',
  'Reserved_Target_Register_No',
  'Reserved_Target_VIN',
  'Reserved_Target_Project',
  'Reserved_Target_Project_Type',
  'Is_In_Use',
  'Main_Car_Register_No',
  'Main_Car_VIN',
  'Main_Car_Model',
  'Main_Car_Project',
  'Main_Car_Project_Type',
  'Replacement_Start_Date',
  'Days_In_Use',
  'Main_Car_Ticket_ID',
  'Main_Car_Garage',
  'Main_Car_Issue',
]

function daysBetweenIso(startIso: string | null, endIso: string): number | null {
  if (!startIso || startIso.length < 10) return null
  const [y1, m1, d1] = startIso.slice(0, 10).split('-').map((n) => parseInt(n, 10))
  const [y2, m2, d2] = endIso.slice(0, 10).split('-').map((n) => parseInt(n, 10))
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return null
  return Math.max(0, Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000))
}

function inferReservedProjectLabel(
  reservedType: string | null,
  reservedRemark: string | null,
  targetProject: string | null
): string {
  if (targetProject && targetProject !== '-' && targetProject !== 'ไม่ระบุ') {
    return targetProject
  }
  const rType = (reservedType || '').trim()
  const rRemark = (reservedRemark || '').trim()
  const combinedLower = `${rType} ${rRemark}`.toLowerCase()
  if (
    combinedLower.includes('lineman') ||
    combinedLower.includes('line man') ||
    combinedLower.includes('ไลน์แมน')
  ) {
    return 'Line Man'
  }
  if (combinedLower.includes('grab') || combinedLower.includes('แกร็บ')) {
    return 'Grab'
  }
  if (rType) return rType
  return '-'
}

export function buildMockReplacementRawTable(): RawTablePayload {
  const rows: RawCellValue[][] = [
    [
      'กองรถทดแทนหลัก (Replacement Fleet)',
      'ไม่ว่าง (กำลังปล่อยใช้งานทดแทน)',
      'Line Man',
      'ทอ-7700',
      'LNADHAB38R1E00901',
      'AION ES',
      'Taxi',
      'EV7',
      'EV7',
      'REPLACEMENT',
      'REPLACEMENT_CAR',
      'Aion ศาลายา',
      'ไม่ติดจอง',
      '-',
      '-',
      '-',
      '',
      '-',
      '-',
      '-',
      '-',
      'ใช้งานอยู่',
      'ทอ-9988',
      'LNADHAB38R1E00005',
      'AION ES',
      'Line Man',
      'Line Man',
      '2026-11-28',
      16,
      11201,
      'Aion ศาลายา',
      'กันชนหน้าบุบ',
    ],
    [
      'กองรถทดแทนหลัก (Replacement Fleet)',
      'ติดจอง (ล็อกโควตาโครงการ / จองระบุคัน)',
      'Line Man',
      'ทอ-7712',
      'LNADHAB38R1E00902',
      'AION ES',
      'Taxi',
      'EV7',
      'EV7',
      'REPLACEMENT',
      'REPLACEMENT_RESERVED',
      'EV7 Yard พระประแดง',
      'ติดจอง',
      'Line Man',
      'จองโควตาโครงการ',
      'รถทดแทน Project Lineman',
      '',
      'โควตากลางโครงการ',
      '-',
      '-',
      '-',
      'ไม่ได้ใช้งาน',
      '-',
      '-',
      '-',
      '-',
      '-',
      '',
      null,
      null,
      '-',
      '-',
    ],
    [
      'กองรถทดแทนหลัก (Replacement Fleet)',
      'ว่าง (รถทดแทนพร้อมใช้งานทันที)',
      'Taxi',
      'ทอ-7733',
      'LNADHAB38R1E00903',
      'Y Plus 490 Premium',
      'Taxi',
      'EV7',
      'EV7',
      'REPLACEMENT',
      'REPLACEMENT_AVAILABLE',
      'EV7 Yard พระประแดง',
      'ไม่ติดจอง',
      '-',
      '-',
      '-',
      '',
      '-',
      '-',
      '-',
      '-',
      'ไม่ได้ใช้งาน',
      '-',
      '-',
      '-',
      '-',
      '-',
      '',
      null,
      null,
      '-',
      '-',
    ],
  ]

  return {
    dataset: 'replacements_all',
    sheetName: 'Raw_Replacement_Fleet',
    title: 'กองรถทดแทนทั้งหมด: ว่าง / ไม่ว่าง / ติดจองแยกโครงการ (Replacement Fleet Raw)',
    columns: REPLACEMENT_RAW_COLUMNS,
    rows,
    totalRows: rows.length,
  }
}

export async function fetchReplacementFleetRawTable(opts: {
  company: CompanyFilter
  project: string
  model: string
}): Promise<RawTablePayload> {
  if (env.MOCK_MODE) {
    return buildMockReplacementRawTable()
  }

  const pool = await getPerformanceDbPool()
  if (!pool) {
    return buildMockReplacementRawTable()
  }

  const todayStr = getBangkokTodayParts().dateStr
  const req = pool.request()
  const invWhere = bindInventoryFilters(req, 'i', opts)

  const res = await req.query(`
    SELECT
      COALESCE(NULLIF(LTRIM(RTRIM(i.RegisterNo)), ''), N'ไม่มีทะเบียน') AS replRegisterNo,
      ISNULL(LTRIM(RTRIM(i.VinNo)), '') AS replVin,
      ISNULL(NULLIF(LTRIM(RTRIM(i.Model)), ''), N'ไม่ระบุ') AS replModel,
      ISNULL(NULLIF(LTRIM(RTRIM(i.Project)), ''), N'ไม่ระบุ') AS replProject,
      ISNULL(NULLIF(LTRIM(RTRIM(i.ProjectType)), ''), N'ไม่ระบุ') AS replProjectType,
      ${derivedCompanyExpr('i')} AS replCompany,
      ISNULL(LTRIM(RTRIM(i.Status)), '') AS replStatus,
      ISNULL(LTRIM(RTRIM(i.StatusType)), '') AS replStatusType,
      COALESCE(locSub.StatusName, NULLIF(LTRIM(RTRIM(i.CurrentLocation)), ''), retLoc.parkLocName, N'-') AS replLocation,

      -- Active Reservation (dbo.EV_ReplacementReserved + Target EV_InventoryItem)
      rsv.ReplacementReservedID AS reservedId,
      NULLIF(LTRIM(RTRIM(rsv.ReservedType)), '') AS reservedType,
      NULLIF(LTRIM(RTRIM(rsv.ReservedRemark)), '') AS reservedRemark,
      CONVERT(VARCHAR(10), rsv.ReservedReleaseDate, 23) AS reservedReleaseDate,
      NULLIF(LTRIM(RTRIM(rsv.TargetVinNo)), '') AS reservedTargetVin,
      NULLIF(LTRIM(RTRIM(targetInv.RegisterNo)), '') AS reservedTargetRegNo,
      NULLIF(LTRIM(RTRIM(targetInv.Project)), '') AS reservedTargetProject,
      NULLIF(LTRIM(RTRIM(targetInv.ProjectType)), '') AS reservedTargetProjectType,

      -- Active Replacement Pairing (dbo.EV_ReplacementItem + dbo.EV_MaintenanceItem + Main EV_InventoryItem)
      act.ReplacementItemID AS activeReplId,
      act.MaintenanceItemID AS mainTicketId,
      CONVERT(VARCHAR(10), act.ReplacementStartDate, 23) AS replStartDate,
      NULLIF(LTRIM(RTRIM(mainInv.RegisterNo)), '') AS mainRegNo,
      NULLIF(LTRIM(RTRIM(mainInv.VinNo)), '') AS mainVin,
      NULLIF(LTRIM(RTRIM(mainInv.Model)), '') AS mainModel,
      NULLIF(LTRIM(RTRIM(mainInv.Project)), '') AS mainProject,
      NULLIF(LTRIM(RTRIM(mainInv.ProjectType)), '') AS mainProjectType,
      COALESCE(garageSub.StatusName, NULLIF(LTRIM(RTRIM(act.ServiceLocationCode)), ''), N'-') AS mainGarage,
      ISNULL(NULLIF(LTRIM(RTRIM(act.IssueTitle)), ''), N'-') AS mainIssue
    FROM dbo.EV_InventoryItem i
    LEFT JOIN dbo.EV_MsSubStatus locSub
      ON i.CurrentLocation = locSub.StatusCode AND locSub.Type = 'LOCATION' AND locSub.IsActive = 1
    OUTER APPLY (
      SELECT TOP 1 mss2.StatusName AS parkLocName
      FROM dbo.EV_ReturnItem ri2
      INNER JOIN dbo.EV_MsSubStatus mss2 ON mss2.StatusCode = ri2.ParkLocation
      WHERE ri2.VinNo = i.VinNo
      ORDER BY ri2.ReturnItemID DESC
    ) retLoc
    OUTER APPLY (
      SELECT TOP 1
        rr.ReplacementReservedID,
        rr.[Type] AS ReservedType,
        rr.Remark AS ReservedRemark,
        rr.ReleaseDate AS ReservedReleaseDate,
        rr.TargetVinNo
      FROM dbo.EV_ReplacementReserved rr
      WHERE rr.VinNo = i.VinNo AND rr.IsActive = 1
      ORDER BY rr.ReplacementReservedID DESC
    ) rsv
    LEFT JOIN dbo.EV_InventoryItem targetInv
      ON rsv.TargetVinNo = targetInv.VinNo AND targetInv.IsActive = 1
    OUTER APPLY (
      SELECT TOP 1
        rp.ReplacementItemID,
        rp.MaintenanceItemID,
        rp.ReplacementStartDate,
        m.InventoryItemID AS MainInventoryItemID,
        m.ServiceLocationCode,
        m.IssueTitle
      FROM dbo.EV_ReplacementItem rp
      INNER JOIN dbo.EV_MaintenanceItem m ON rp.MaintenanceItemID = m.MaintenanceItemID
      WHERE rp.VinNo = i.VinNo
        AND rp.IsActive = 1
        AND (rp.ReplacementReturnDate IS NULL OR rp.ReplacementReturnDate >= CAST(GETDATE() AS DATE))
      ORDER BY
        CASE WHEN m.CarStatusCode NOT IN ('COMPLETE', 'GARAGE_COMPLETE') THEN 0 ELSE 1 END,
        rp.ReplacementItemID DESC
    ) act
    LEFT JOIN dbo.EV_InventoryItem mainInv
      ON act.MainInventoryItemID = mainInv.InventoryItemID
    LEFT JOIN dbo.EV_MsSubStatus garageSub
      ON LTRIM(RTRIM(act.ServiceLocationCode)) = garageSub.StatusCode
      AND garageSub.Type = 'LOCATION'
      AND garageSub.IsActive = 1
    WHERE i.IsActive = 1
      AND (
        i.Status = 'REPLACEMENT'
        OR i.StatusType LIKE '%REPLACEMENT%'
        OR (i.Status = 'AVAILABLE' AND i.StatusType = 'AVAILABLE_USE')
        OR rsv.ReplacementReservedID IS NOT NULL
        OR act.ReplacementItemID IS NOT NULL
      )
      ${invWhere}
    ORDER BY
      CASE
        WHEN act.ReplacementItemID IS NOT NULL OR i.StatusType = 'REPLACEMENT_CAR' THEN 1
        WHEN rsv.ReplacementReservedID IS NOT NULL OR i.StatusType = 'REPLACEMENT_RESERVED' THEN 2
        WHEN i.StatusType = 'REPLACEMENT_AVAILABLE' THEN 3
        WHEN i.Status = 'MAINTENANCE' OR i.StatusType LIKE '%MAINTENANCE%' THEN 4
        ELSE 5
      END ASC,
      i.RegisterNo ASC
  `)

  const rows: RawCellValue[][] = (res.recordset as Array<{
    replRegisterNo: string
    replVin: string
    replModel: string
    replProject: string
    replProjectType: string
    replCompany: string
    replStatus: string
    replStatusType: string
    replLocation: string
    reservedId: number | null
    reservedType: string | null
    reservedRemark: string | null
    reservedReleaseDate: string | null
    reservedTargetVin: string | null
    reservedTargetRegNo: string | null
    reservedTargetProject: string | null
    reservedTargetProjectType: string | null
    activeReplId: number | null
    mainTicketId: number | null
    replStartDate: string | null
    mainRegNo: string | null
    mainVin: string | null
    mainModel: string | null
    mainProject: string | null
    mainProjectType: string | null
    mainGarage: string
    mainIssue: string
  }>).map((r) => {
    const statusUpper = r.replStatus.toUpperCase()
    const subUpper = r.replStatusType.toUpperCase()

    const isStandbyPool =
      statusUpper === 'AVAILABLE' &&
      subUpper === 'AVAILABLE_USE' &&
      !r.activeReplId &&
      !r.reservedId

    const fleetScope = isStandbyPool
      ? 'คลังรถว่างสำรอง (Standby Available Use)'
      : 'กองรถทดแทนหลัก (Replacement Fleet)'

    const isMaint = statusUpper === 'MAINTENANCE' || subUpper.includes('MAINTENANCE')
    const isInUse = !isMaint && (r.activeReplId !== null || subUpper === 'REPLACEMENT_CAR')
    const isReserved =
      !isInUse &&
      !isMaint &&
      (r.reservedId !== null || subUpper.includes('RESERVE'))

    let availabilityGroup = 'ว่าง (รถทดแทนพร้อมใช้งานทันที)'
    if (isMaint) {
      availabilityGroup = 'ไม่ว่าง (รถทดแทนจอดซ่อมเอง)'
    } else if (isInUse) {
      availabilityGroup = 'ไม่ว่าง (กำลังปล่อยใช้งานทดแทน)'
    } else if (isReserved) {
      availabilityGroup = 'ติดจอง (ล็อกโควตาโครงการ / จองระบุคัน)'
    } else if (isStandbyPool) {
      availabilityGroup = 'ว่างสำรอง (รถมือสองพร้อมใช้ Standby)'
    }

    const reservedProjectLabel =
      r.reservedId !== null || subUpper.includes('RESERVE')
        ? inferReservedProjectLabel(r.reservedType, r.reservedRemark, r.reservedTargetProject)
        : '-'

    let reportProject = r.replProject
    if (isInUse && r.mainProject) {
      reportProject = r.mainProject
    } else if (isReserved && reservedProjectLabel !== '-') {
      reportProject = reservedProjectLabel
    }

    const reservedQuotaType =
      r.reservedId !== null || subUpper.includes('RESERVE')
        ? r.reservedTargetVin
          ? 'จองระบุคันหลัก'
          : 'จองโควตาโครงการ'
        : '-'

    const daysInUse = isInUse ? daysBetweenIso(r.replStartDate, todayStr) : null

    return [
      fleetScope,
      availabilityGroup,
      reportProject,
      r.replRegisterNo,
      r.replVin,
      r.replModel,
      r.replProject,
      r.replProjectType,
      r.replCompany,
      r.replStatus || '-',
      r.replStatusType || '-',
      r.replLocation,
      r.reservedId !== null || subUpper.includes('RESERVE') ? 'ติดจอง' : 'ไม่ติดจอง',
      reservedProjectLabel,
      reservedQuotaType,
      r.reservedRemark || '-',
      r.reservedReleaseDate || '',
      r.reservedTargetRegNo || (r.reservedId ? 'โควตากลางโครงการ' : '-'),
      r.reservedTargetVin || '-',
      r.reservedTargetProject || '-',
      r.reservedTargetProjectType || '-',
      isInUse ? 'ใช้งานอยู่' : 'ไม่ได้ใช้งาน',
      r.mainRegNo || '-',
      r.mainVin || '-',
      r.mainModel || '-',
      r.mainProject || '-',
      r.mainProjectType || '-',
      r.replStartDate || '',
      daysInUse,
      r.mainTicketId,
      isInUse ? r.mainGarage : '-',
      isInUse ? r.mainIssue : '-',
    ]
  })

  return {
    dataset: 'replacements_all',
    sheetName: 'Raw_Replacement_Fleet',
    title: 'กองรถทดแทนทั้งหมด: ว่าง / ไม่ว่าง / ติดจองแยกโครงการ (Replacement Fleet Raw)',
    columns: REPLACEMENT_RAW_COLUMNS,
    rows,
    totalRows: rows.length,
  }
}

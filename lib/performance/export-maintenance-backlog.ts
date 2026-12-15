import * as XLSX from 'xlsx'
import type { MaintenanceBacklogReportResponse } from './maintenance-backlog-types'

function autoSizeWorksheetColumns(
  ws: XLSX.WorkSheet,
  headers: string[],
  rows: Array<Array<string | number | null>>
): void {
  ws['!cols'] = headers.map((col, idx) => {
    const sampleMax = rows.slice(0, 250).reduce((maxLen, row) => {
      const cellLen = String(row[idx] ?? '').length
      return Math.max(maxLen, cellLen)
    }, col.length)
    return { wch: Math.min(Math.max(sampleMax + 3, 14), 46) }
  })
}

/**
 * Export 4-Sheet Flat Excel Workbook (.xlsx) optimized for:
 * 1) AI Slide Generation (ChatGPT / Claude / Gemini / Gamma / Copilot)
 * 2) Excel PivotTable & Power BI Analysis
 *
 * Every sheet has Row 1 = Clean Single-Row Column Headers (zero merged cells).
 */
export function exportMaintenanceBacklogAiWorkbook(
  report: MaintenanceBacklogReportResponse
): void {
  const wb = XLSX.utils.book_new()
  const tierOpts = report.insuranceTierOptions
  const compOpts = report.insuranceCompanyOptions

  // ─── Sheet 1: Executive Summary 6-Month Trend (Flat Table) ──────────────
  const summaryHeaders: string[] = [
    'Snapshot_Month',
    'Snapshot_Label',
    'Cutoff_Date',
    'Total_Backlog_Cars',
    'Total_Backlog_Tickets',
    'With_Contract_Total_Cars',
    'Contract_With_Replacement_Cars',
    'Contract_Without_Replacement_Cars',
    'No_Owner_Vacant_Cars',
    ...tierOpts.map((t) => `InsTier_${t.label}_Cars`),
    ...compOpts.map((c) => `InsCompany_${c.label}_Cars`),
    'Has_Claim_Number_Cars',
    'Heavy_Damage_Backlog_Cars',
    'Light_Damage_Backlog_Cars',
    'Backlog_Age_0_7_Days',
    'Backlog_Age_8_14_Days',
    'Backlog_Age_15_30_Days',
    'Backlog_Age_Over_30_Days',
    'Avg_Backlog_Age_Days',
    'Completed_Total_Cars',
    'Completed_Within_7_Days',
    'Completed_8_14_Days',
    'Completed_15_30_Days',
    'Completed_Over_30_Days',
    'Avg_Completed_Repair_Days',
  ]

  const summaryRows: Array<Array<string | number>> = report.snapshots.map((s) => [
    s.monthKey,
    s.fullLabel,
    s.cutoffDate,
    s.totalBacklogCars,
    s.totalBacklogTickets,
    s.withContractTotal,
    s.withReplacement,
    s.contractWithoutReplacement,
    s.noOwner,
    ...tierOpts.map((t) => s.insuranceByTier[t.code] || 0),
    ...compOpts.map((c) => s.insuranceByCompany[c.code] || 0),
    s.hasClaimNumberCount,
    s.backlogHeavyCount,
    s.backlogLightCount,
    s.backlogAging0to7,
    s.backlogAging8to14,
    s.backlogAging15to30,
    s.backlogAgingOver30,
    s.avgBacklogAgeDays,
    s.completedTotalCars,
    s.completedWithin7Days,
    s.completed8To14Days,
    s.completed15To30Days,
    s.completedOver30Days,
    s.avgCompletedRepairDays,
  ])

  const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows])
  autoSizeWorksheetColumns(wsSummary, summaryHeaders, summaryRows)
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary_6M_Trend')

  // ─── Sheet 2: Insurance Company x Tier Cross-Tab by Month ───────────────
  const crossHeaders = [
    'Snapshot_Month',
    'Snapshot_Label',
    'Cutoff_Date',
    'Insurance_Company',
    'Insurance_Tier',
    'Backlog_Cars',
    'Share_Of_Month_Backlog_Pct',
  ]
  const crossRows: Array<Array<string | number>> = []
  for (const s of report.snapshots) {
    for (const cell of s.insuranceCrossTab) {
      const pct =
        s.totalBacklogCars > 0
          ? Math.round((cell.count / s.totalBacklogCars) * 1000) / 10
          : 0
      crossRows.push([
        s.monthKey,
        s.fullLabel,
        s.cutoffDate,
        cell.companyLabel,
        cell.tierLabel,
        cell.count,
        pct,
      ])
    }
  }
  const wsCross = XLSX.utils.aoa_to_sheet([crossHeaders, ...crossRows])
  autoSizeWorksheetColumns(wsCross, crossHeaders, crossRows)
  XLSX.utils.book_append_sheet(wb, wsCross, 'Insurance_Company_x_Tier')

  // ─── Sheet 3: Raw Vehicle-Level Backlog Detail at Each EOM ──────────────
  const backlogHeaders = [
    'Snapshot_Month',
    'Snapshot_Label',
    'Cutoff_Date',
    'Primary_Ticket_ID',
    'Open_Tickets_On_Car',
    'Register_No',
    'VIN',
    'Model',
    'Project',
    'Project_Type',
    'Company',
    'Inventory_SubStatus',
    'Ticket_Status',
    'Ownership_Segment',
    'Has_Active_Contract',
    'Contract_No',
    'Has_Replacement_Car',
    'Replacement_Register_No',
    'Replacement_Start_Date',
    'Insurance_Company',
    'Insurance_Tier',
    'Insurance_Policy_No',
    'Insurance_End_Date',
    'Insurance_Info_Source',
    'Claim_Number',
    'Problem_Type',
    'Damage_Severity',
    'Fault_Party',
    'Garage_Location',
    'Repair_Entry_Date',
    'Actual_Finish_Date',
    'Days_Pending_At_Cutoff',
    'Pending_Age_Bucket',
    'Issue_Title',
  ]

  const backlogRows: Array<Array<string | number>> = report.backlogDetails.map((r) => [
    r.snapshotMonth,
    r.snapshotLabel,
    r.cutoffDate,
    r.ticketId ?? '-',
    r.openTicketsOnCar,
    r.registerNo,
    r.vinNo,
    r.model,
    r.inventoryProject,
    r.project,
    r.company,
    r.inventorySubStatus,
    r.ticketStatusLabel,
    r.ownershipLabel,
    r.hasContract ? 'มีสัญญา' : 'ไม่มีสัญญา',
    r.contractNo,
    r.hasReplacement ? 'มีรถทดแทน' : 'ไม่มีรถทดแทน',
    r.replacementRegNo,
    r.replacementStartDate,
    r.insuranceCompany,
    r.insuranceTier,
    r.insurancePolicyNo,
    r.insuranceEndDate,
    r.insuranceSource,
    r.claimNumber,
    r.problemType,
    r.damageCase,
    r.faultParty,
    r.garageLocation,
    r.entryDate,
    r.actualFinishDate,
    r.daysPendingAtCutoff,
    r.pendingAgeBucketLabel,
    r.issueTitle,
  ])

  const wsBacklog = XLSX.utils.aoa_to_sheet([backlogHeaders, ...backlogRows])
  autoSizeWorksheetColumns(wsBacklog, backlogHeaders, backlogRows)
  XLSX.utils.book_append_sheet(wb, wsBacklog, 'Raw_Backlog_EOM_Detail')

  // ─── Sheet 4: Raw Vehicle-Level Completed Repairs & SLA Turnaround ──────
  const completedHeaders = [
    'Completed_Month',
    'Completed_Month_Label',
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
    'Used_Replacement_Car',
    'Replacement_Register_No',
    'Insurance_Company',
    'Insurance_Tier',
    'Claim_Number',
    'Problem_Type',
    'Damage_Severity',
    'Garage_Location',
    'Repair_Start_Date',
    'Repair_Finish_Date',
    'Repair_Duration_Days',
    'SLA_Duration_Bucket',
    'Issue_Title',
  ]

  const completedRows: Array<Array<string | number>> = report.completedDetails.map((c) => [
    c.completedMonth,
    c.completedMonthLabel,
    c.ticketId,
    c.registerNo,
    c.vinNo,
    c.model,
    c.inventoryProject,
    c.project,
    c.company,
    c.ownershipLabel,
    c.hasContract ? 'มีสัญญา' : 'ไม่มีสัญญา',
    c.contractNo,
    c.hadReplacement ? 'ใช้รถทดแทน' : 'ไม่ใช้รถทดแทน',
    c.replacementRegNo,
    c.insuranceCompany,
    c.insuranceTier,
    c.claimNumber,
    c.problemType,
    c.damageCase,
    c.garageLocation,
    c.startDate,
    c.finishDate,
    c.repairDays,
    c.slaBucketLabel,
    c.issueTitle,
  ])

  const wsCompleted = XLSX.utils.aoa_to_sheet([completedHeaders, ...completedRows])
  autoSizeWorksheetColumns(wsCompleted, completedHeaders, completedRows)
  XLSX.utils.book_append_sheet(wb, wsCompleted, 'Raw_Completed_SLA_Detail')

  // ─── Sheet 5: Complete Replacement Fleet Raw Data (ว่าง / ไม่ว่าง / ติดจอง + Project) ───
  if (report.replacementFleetRaw && report.replacementFleetRaw.rows.length > 0) {
    const replHeaders = report.replacementFleetRaw.columns
    const replRows = report.replacementFleetRaw.rows
    const wsRepl = XLSX.utils.aoa_to_sheet([replHeaders, ...replRows])
    autoSizeWorksheetColumns(wsRepl, replHeaders, replRows)
    XLSX.utils.book_append_sheet(wb, wsRepl, 'Raw_Replacement_Fleet')
  }

  const firstKey = report.snapshots[0]?.monthKey || 'Start'
  const lastKey = report.snapshots[report.snapshots.length - 1]?.monthKey || 'End'
  XLSX.writeFile(
    wb,
    `EV7_Maintenance_Backlog_${report.filters.months}M_${firstKey}_to_${lastKey}.xlsx`
  )
}

/**
 * Generate a clean, structured Markdown brief + ready-to-use prompt
 * so the user can paste directly into AI (ChatGPT, Claude, Gemini, Gamma) to create slides.
 */
export function buildAiSlideMarkdownBrief(
  report: MaintenanceBacklogReportResponse
): string {
  const lines: string[] = []
  lines.push(`# ข้อมูลสรุปเทรนด์งานค้างซ่อม ณ สิ้นเดือน และประสิทธิภาพเวลาซ่อมเสร็จ (${report.periodRangeLabel})`)
  lines.push(
    `ตัวกรอง: บริษัท=${report.filters.company}, โปรเจกต์=${report.filters.project}, รุ่นรถ=${report.filters.model}`
  )
  lines.push('')

  lines.push('## 1. ตารางเทรนด์รถค้างซ่อม ณ สิ้นเดือน แยกสถานะสัญญาและรถทดแทน (หน่วย: คัน)')
  lines.push(
    '| งวดสิ้นเดือน | ค้างซ่อมรวม | มีสัญญารวม | มีสัญญา (มีรถทดแทน) | มีสัญญา (ไม่มีรถทดแทน) | ไม่มีเจ้าของ (รถว่าง) | อายุค้างเฉลี่ย (วัน) | ค้างเกิน 30 วัน |'
  )
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const s of report.snapshots) {
    lines.push(
      `| ${s.shortLabel} (${s.cutoffDate}) | ${s.totalBacklogCars} | ${s.withContractTotal} | ${s.withReplacement} | ${s.contractWithoutReplacement} | ${s.noOwner} | ${s.avgBacklogAgeDays} | ${s.backlogAgingOver30} |`
    )
  }
  lines.push('')

  lines.push('## 2. ตารางระยะเวลาซ่อมเสร็จในแต่ละเดือน (SLA Turnaround หน่วย: คัน)')
  lines.push(
    '| งวดเดือน | ซ่อมเสร็จรวม | ภายใน 7 วัน | 8-14 วัน | 15-30 วัน | เกิน 30 วัน | เวลาซ่อมเฉลี่ย MTTR (วัน) |'
  )
  lines.push('|---|---:|---:|---:|---:|---:|---:|')
  for (const s of report.snapshots) {
    lines.push(
      `| ${s.shortLabel} | ${s.completedTotalCars} | ${s.completedWithin7Days} | ${s.completed8To14Days} | ${s.completed15To30Days} | ${s.completedOver30Days} | ${s.avgCompletedRepairDays} |`
    )
  }
  lines.push('')

  if (report.insuranceTierOptions.length > 0) {
    const tierHeaders = report.insuranceTierOptions.map((t) => t.label).join(' | ')
    const tierAlign = report.insuranceTierOptions.map(() => '---:').join('|')
    lines.push('## 3. รถค้างซ่อม ณ สิ้นเดือน แยกตามประเภท/ชั้นประกัน (หน่วย: คัน)')
    lines.push(`| งวดสิ้นเดือน | ${tierHeaders} |`)
    lines.push(`|---|${tierAlign}|`)
    for (const s of report.snapshots) {
      const cells = report.insuranceTierOptions
        .map((t) => String(s.insuranceByTier[t.code] || 0))
        .join(' | ')
      lines.push(`| ${s.shortLabel} | ${cells} |`)
    }
    lines.push('')
  }

  if (report.insuranceCompanyOptions.length > 0) {
    const compHeaders = report.insuranceCompanyOptions.map((c) => c.label).join(' | ')
    const compAlign = report.insuranceCompanyOptions.map(() => '---:').join('|')
    lines.push('## 4. รถค้างซ่อม ณ สิ้นเดือน แยกตามบริษัทประกัน (หน่วย: คัน)')
    lines.push(`| งวดสิ้นเดือน | ${compHeaders} |`)
    lines.push(`|---|${compAlign}|`)
    for (const s of report.snapshots) {
      const cells = report.insuranceCompanyOptions
        .map((c) => String(s.insuranceByCompany[c.code] || 0))
        .join(' | ')
      lines.push(`| ${s.shortLabel} | ${cells} |`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

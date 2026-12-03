import * as XLSX from 'xlsx'
import { exportToExcelMultiSheet } from '@/lib/exportExcel'
import { MATRIX_METRIC_ROWS } from './chart-configs'
import type {
  PerformanceReportResponse,
  RawDataExportResponse,
  RawTablePayload,
} from './types'

/**
 * 1. Export Formatted Executive Summary Workbook (.xlsx)
 */
export function exportPerformanceWorkbook(report: PerformanceReportResponse): void {
  const periodLabel = report.periodSummaryLabel

  const seriesHeaders = [
    'งวดเวลา',
    'วันเริ่มต้น',
    'วันสิ้นสุด',
    ...MATRIX_METRIC_ROWS.map((m) => `${m.label} (${m.unit})`),
  ]
  const seriesRows = report.series.map((pt) => [
    pt.fullLabel,
    pt.startDate,
    pt.endDate,
    ...MATRIX_METRIC_ROWS.map((m) => Number(pt[m.key] ?? 0)),
  ])

  const garageHeaders = [
    'ลำดับ',
    'รหัสสถานที่',
    'ศูนย์บริการ / อู่ซ่อม',
    'ซ่อมเสร็จในงวด (ใบงาน)',
    'ค้างซ่อมปัจจุบัน (ใบงาน)',
    'เคสซ่อมหนัก (ใบงาน)',
    'เวลาซ่อมเฉลี่ย MTTR (วัน)',
  ]
  const garageRows = report.garageScorecard.map((g, idx) => [
    idx + 1,
    g.locationCode,
    g.locationName,
    g.completedCount,
    g.pendingCount,
    g.heavyCount,
    g.avgRepairDays ?? '-',
  ])

  const complianceHeaders = [
    'หมวดเอกสาร',
    'คุ้มครองปกติ (คัน)',
    'ใกล้หมด 31-60 วัน (คัน)',
    'ใกล้หมด <=30 วัน (คัน)',
    'หมดอายุแล้ว (คัน)',
    'ไม่มีข้อมูล (คัน)',
    'อัตราความพร้อม (%)',
  ]
  const complianceRows = report.compliancePillars.map((c) => [
    c.label,
    c.active,
    c.expiring60,
    c.expiring30,
    c.expired,
    c.missing,
    c.coverageRate,
  ])

  const forecastHeaders = [
    'เดือนที่ครบกำหนด',
    'ประกันภาคสมัครใจ (คัน)',
    'พ.ร.บ. (คัน)',
    'ภาษีรถยนต์ (คัน)',
    'ภาษีมิเตอร์ (คัน)',
  ]
  const forecastRows = report.expiryForecastSeries.map((f) => [
    f.fullLabel,
    f.insuranceExpiring,
    f.actExpiring,
    f.vehicleTaxExpiring,
    f.meterTaxExpiring,
  ])

  exportToExcelMultiSheet({
    fileName: `EV7_Summary_Performance_${report.filters.granularity}_${report.filters.year}`,
    sheets: [
      {
        sheetName: 'สรุปรายงวด',
        reportName: 'ตารางสรุปผลการดำเนินงานรายงวด (Executive Summary)',
        periodLabel,
        headers: seriesHeaders,
        rows: seriesRows,
      },
      {
        sheetName: 'ประสิทธิภาพอู่ซ่อม',
        reportName: 'จัดอันดับประสิทธิภาพศูนย์บริการและอู่ซ่อม (Garage SLA)',
        periodLabel,
        headers: garageHeaders,
        rows: garageRows,
      },
      {
        sheetName: 'สถานะกรมธรรม์_ภาษี',
        reportName: 'สรุปความพร้อมด้านประกันภัย พ.ร.บ. และภาษีรถยนต์',
        periodLabel,
        headers: complianceHeaders,
        rows: complianceRows,
      },
      {
        sheetName: 'คาดการณ์ต่ออายุ12เดือน',
        reportName: 'คาดการณ์รถครบกำหนดต่ออายุเอกสารล่วงหน้า 12 เดือน',
        periodLabel: 'ล่วงหน้า 12 เดือนนับจากปัจจุบัน',
        headers: forecastHeaders,
        rows: forecastRows,
      },
    ],
  })
}

/**
 * 2. Export BI-Ready Flat Raw Data Workbook (.xlsx)
 * Row 1 = Clean Column Names (no merged title banners) so Excel PivotTable, Power BI,
 * Power Query, and Looker Studio detect schema automatically.
 */
export function exportRawFlatWorkbook(payload: RawDataExportResponse): void {
  const wb = XLSX.utils.book_new()

  for (const tbl of payload.tables) {
    const aoa = [tbl.columns, ...tbl.rows]
    const ws = XLSX.utils.aoa_to_sheet(aoa)

    ws['!cols'] = tbl.columns.map((col, idx) => {
      const sampleLen = tbl.rows.slice(0, 200).reduce((max, r) => {
        const len = String(r[idx] ?? '').length
        return Math.max(max, len)
      }, col.length)
      return { wch: Math.min(Math.max(sampleLen + 3, 14), 48) }
    })

    const cleanSheet = tbl.sheetName.replace(/[\\/?*:[\]]/g, '').slice(0, 31)
    XLSX.utils.book_append_sheet(wb, ws, cleanSheet)
  }

  XLSX.writeFile(
    wb,
    `EV7_BI_RawData_${payload.startDate}_to_${payload.endDate}.xlsx`
  )
}

/**
 * 3. Export Single BI-Ready Flat CSV (UTF-8 with BOM so Thai opens cleanly in Excel)
 */
export function exportRawFlatCsv(table: RawTablePayload, startDate: string, endDate: string): void {
  const escapeCsvCell = (val: string | number | null): string => {
    if (val === null || val === undefined) return ''
    const str = String(val)
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }

  const lines = [
    table.columns.map(escapeCsvCell).join(','),
    ...table.rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]

  // Prefix UTF-8 BOM (\uFEFF) for Thai character support in Excel
  const csvContent = '\uFEFF' + lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = `${table.sheetName}_${startDate}_to_${endDate}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

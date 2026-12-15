export type PeriodGranularity = 'monthly' | 'weekly'

export type CompanyFilter = 'ALL' | 'EV7' | 'GI'

export type PerformanceDomainId =
  | 'all'
  | 'delivery'
  | 'retention'
  | 'maintenance'
  | 'compliance'

export type RawDatasetKey =
  | 'deliveries'
  | 'returns_repossess'
  | 'maintenance'
  | 'maintenance_eom_backlog'
  | 'replacements_all'
  | 'policies_tax'
  | 'delivery_plan'

export interface PerformanceQueryFilters {
  granularity: PeriodGranularity
  year: number
  weeks: number
  company: CompanyFilter
  project: string
  model: string
}

export interface SelectOption {
  value: string
  label: string
}

export interface PerformanceFilterOptions {
  years: number[]
  companies: SelectOption[]
  projects: SelectOption[]
  models: SelectOption[]
}

export interface DateBucketMeta {
  key: string          // 'YYYY-MM' for monthly, 'YYYY-MM-DD' (Monday) for weekly
  shortLabel: string   // e.g. 'มิ.ย.' or 'W24 (8 มิ.ย.)'
  fullLabel: string    // e.g. 'มิถุนายน 2569' or '8 มิ.ย. – 14 มิ.ย. 2569'
  startDate: string    // 'YYYY-MM-DD'
  endDate: string      // 'YYYY-MM-DD'
}

export interface PerformanceTimeSeriesPoint extends DateBucketMeta {
  // 1. ส่งมอบ & สัญญา
  deliveryPlan: number
  deliveryTotal: number
  deliveryNew: number
  deliveryUsed: number
  prevDeliveryTotal: number

  // 2. รับคืน & ความเสี่ยง
  returnsTotal: number
  returnsNormal: number
  returnsLineman: number
  repossessions: number
  netFleetAddition: number

  // 3. ซ่อมบำรุง & อู่
  repairsReported: number
  repairsCompleted: number
  repairsHeavy: number
  repairsAccident: number
  avgRepairDays: number
  prevRepairsCompleted: number
  replacementsOut: number
  replacementsReturned: number

  // 4. กรมธรรม์ & ภาษี (ยอดอัปเดต & ยอดครบกำหนดในแต่ละงวด)
  policyRenewals: number
  insuranceExpiring: number
  actExpiring: number
  vehicleTaxExpiring: number
  meterTaxExpiring: number
}

export type NumericSeriesKey = Exclude<keyof PerformanceTimeSeriesPoint, keyof DateBucketMeta>

export interface PortfolioLiveSnapshot {
  totalFleet: number
  activeOnRoad: number
  onRentOnRoad: number
  onRentInMaintenance: number
  availableNew: number
  availableUsed: number
  productionPipeline: number
  inMaintenanceTotal: number
  replacementActive: number
  replacementReady: number
  utilizationRate: number
}

export interface PeriodKpiComparison {
  id: string
  label: string
  subLabel: string
  unit: string
  icon: string
  accent: 'emerald' | 'indigo' | 'amber' | 'rose' | 'sky' | 'violet'
  periodTotal: number
  latestValue: number
  previousValue: number
  deltaPercent: number | null
  positiveDirection: 'up' | 'down' | 'neutral'
  sparklineKey: NumericSeriesKey
}

export interface GaragePerformanceRow {
  locationCode: string
  locationName: string
  completedCount: number
  pendingCount: number
  heavyCount: number
  avgRepairDays: number | null
}

export interface CategoryBreakdownItem {
  code: string
  label: string
  count: number
  sharePercent: number
}

export interface CompliancePillarStat {
  category: 'INSURANCE' | 'ACT' | 'VEHICLE_TAX' | 'METER_TAX'
  label: string
  active: number
  expiring60: number
  expiring30: number
  expired: number
  missing: number
  coverageRate: number
}

export interface PerformanceReportResponse {
  filters: PerformanceQueryFilters
  filterOptions: PerformanceFilterOptions
  periodSummaryLabel: string
  series: PerformanceTimeSeriesPoint[]
  expiryForecastSeries: Array<{
    key: string
    shortLabel: string
    fullLabel: string
    insuranceExpiring: number
    actExpiring: number
    vehicleTaxExpiring: number
    meterTaxExpiring: number
  }>
  portfolioSnapshot: PortfolioLiveSnapshot
  kpis: PeriodKpiComparison[]
  garageScorecard: GaragePerformanceRow[]
  problemBreakdown: CategoryBreakdownItem[]
  returnReasonBreakdown: CategoryBreakdownItem[]
  compliancePillars: CompliancePillarStat[]
  fetchedAt: string
  mockMode: boolean
}

export interface ChartLineSeriesConfig {
  key: NumericSeriesKey
  label: string
  color: string
  unit: string
  strokeDasharray?: string
  yAxisId?: 'left' | 'right'
  defaultHidden?: boolean
  isYoYSeries?: boolean
}

export interface PerformanceChartSectionConfig {
  id: string
  domain: Exclude<PerformanceDomainId, 'all'>
  title: string
  subtitle: string
  icon: string
  badgeText: string
  rightAxisUnit?: string
  showAverageKey?: NumericSeriesKey
  lines: ChartLineSeriesConfig[]
}

// ─── Raw Data Self-Service BI Structures ─────────────────────────────

export type RawCellValue = string | number | null

export interface RawTablePayload {
  dataset: RawDatasetKey
  sheetName: string
  title: string
  columns: string[]
  rows: RawCellValue[][]
  totalRows: number
}

export interface RawDataExportResponse {
  startDate: string
  endDate: string
  company: CompanyFilter
  project: string
  model: string
  tables: RawTablePayload[]
  generatedAt: string
  mockMode: boolean
}

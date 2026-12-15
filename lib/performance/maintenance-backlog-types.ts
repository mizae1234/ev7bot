import type { CompanyFilter, RawTablePayload } from './types'

export type OwnershipSegmentCode =
  | 'CONTRACT_WITH_REPLACEMENT'
  | 'CONTRACT_NO_REPLACEMENT'
  | 'NO_OWNER'

export type RepairDurationBucketCode =
  | 'D_0_7'
  | 'D_8_14'
  | 'D_15_30'
  | 'D_GT_30'

export interface MaintenanceBacklogQueryFilters {
  months: number // e.g. 6 or 12
  includeCurrentMonth: boolean
  includeDetails?: boolean
  company: CompanyFilter
  project: string
  model: string
}

export interface DynamicBreakdownCount {
  code: string
  label: string
  count: number
  sharePercent: number
}

export interface InsuranceCompanyTierCell {
  companyCode: string
  companyLabel: string
  tierCode: string
  tierLabel: string
  count: number
}

export interface BacklogMonthSnapshot {
  monthKey: string           // 'YYYY-MM'
  shortLabel: string         // e.g. 'พ.ย. 69'
  fullLabel: string          // e.g. 'สิ้นเดือน พฤศจิกายน 2569'
  cutoffDate: string         // 'YYYY-MM-DD' (actual EOM date, or today if MTD)
  monthStartDate: string     // 'YYYY-MM-01'
  isPartialCurrentMonth: boolean

  // 1. ยอดค้างซ่อม ณ สิ้นเดือน (นับระดับคัน ไม่ซ้ำใบงาน)
  totalBacklogCars: number
  totalBacklogTickets: number

  // 2. สถานะสัญญา & รถทดแทน ณ สิ้นเดือน
  withContractTotal: number           // รถที่มีสัญญาทั้งหมด (= withReplacement + contractWithoutReplacement)
  withReplacement: number             // มีสัญญา + มีรถทดแทน
  contractWithoutReplacement: number  // มีสัญญา + ไม่มีรถทดแทน
  noOwner: number                     // ไม่มีเจ้าของ / ไม่มีสัญญาเช่า Active ณ สิ้นเดือน

  // 3. อายุงานที่ค้างซ่อมอยู่ ณ สิ้นเดือน (Backlog Aging)
  backlogAging0to7: number
  backlogAging8to14: number
  backlogAging15to30: number
  backlogAgingOver30: number
  avgBacklogAgeDays: number

  // 4. เคสซ่อมหนัก / ซ่อมเบา ในกลุ่มค้างซ่อม ณ สิ้นเดือน
  backlogHeavyCount: number
  backlogLightCount: number
  backlogOtherCaseCount: number

  // 5. ประกันของรถที่ค้างซ่อม ณ สิ้นเดือน (Dynamic จาก Master DB ไม่ Hardcode)
  insuranceByTier: Record<string, number>     // keyed by tierCode (e.g. 'DV1', 'DV3', 'DV5', 'NONE')
  insuranceByCompany: Record<string, number>  // keyed by companyCode
  insuranceCrossTab: InsuranceCompanyTierCell[]
  hasClaimNumberCount: number                 // มีเลขเคลมประกันระบุบนใบงาน

  // 6. รถที่ซ่อมเสร็จภายในเดือนนั้น แยกตามระยะเวลาซ่อม (SLA Turnaround)
  completedTotalCars: number
  completedWithin7Days: number    // 0 - 7 วัน
  completed8To14Days: number      // 8 - 14 วัน (ภายใน 14 วัน)
  completed15To30Days: number     // 15 - 30 วัน (ภายใน 30 วัน)
  completedOver30Days: number     // > 30 วัน (เกิน 30 วัน)
  avgCompletedRepairDays: number  // MTTR เฉลี่ยของรถที่ซ่อมเสร็จในเดือนนั้น
}

export interface SeriesLegendOption {
  code: string
  label: string
  color: string
  totalCount: number
}

export interface BacklogRawVehicleDetailRow {
  snapshotMonth: string           // 'YYYY-MM'
  snapshotLabel: string           // 'สิ้นเดือน พ.ย. 2569'
  cutoffDate: string              // 'YYYY-MM-DD'
  ticketId: number | null
  openTicketsOnCar: number
  registerNo: string
  vinNo: string
  model: string
  inventoryProject: string
  project: string
  company: string
  inventorySubStatus: string      // e.g. 'รถเช่าเข้าซ่อม', 'รถใช้แล้วเข้าซ่อม', 'รถซ่อมเสร็จ รอลูกค้ามารับ'
  ticketStatusLabel: string       // e.g. 'กำลังซ่อม', 'รอเข้าซ่อม', 'ซ่อมเสร็จ รอมารับ', 'รอเปิดใบงานซ่อม'
  ownershipCode: OwnershipSegmentCode
  ownershipLabel: string
  hasContract: boolean
  contractNo: string
  hasReplacement: boolean
  replacementRegNo: string
  replacementStartDate: string
  insuranceCompanyCode: string
  insuranceCompany: string
  insuranceTierCode: string
  insuranceTier: string
  insurancePolicyNo: string
  insuranceEndDate: string
  insuranceSource: string         // 'ระบุบนใบซ่อม' | 'อ้างอิงกรมธรรม์รถ' | 'ไม่มีข้อมูล'
  claimNumber: string
  problemType: string
  damageCase: string
  faultParty: string
  garageLocation: string
  entryDate: string
  actualFinishDate: string
  daysPendingAtCutoff: number
  pendingAgeBucketCode: RepairDurationBucketCode
  pendingAgeBucketLabel: string
  issueTitle: string
}

export interface CompletedSlaRawDetailRow {
  completedMonth: string          // 'YYYY-MM'
  completedMonthLabel: string     // 'พ.ย. 2569'
  ticketId: number
  registerNo: string
  vinNo: string
  model: string
  inventoryProject: string
  project: string
  company: string
  ownershipLabel: string
  hasContract: boolean
  contractNo: string
  hadReplacement: boolean
  replacementRegNo: string
  insuranceCompany: string
  insuranceTier: string
  claimNumber: string
  problemType: string
  damageCase: string
  garageLocation: string
  startDate: string
  finishDate: string
  repairDays: number
  slaBucketCode: RepairDurationBucketCode
  slaBucketLabel: string
  issueTitle: string
}

export interface MaintenanceBacklogReportResponse {
  filters: MaintenanceBacklogQueryFilters
  periodRangeLabel: string
  snapshots: BacklogMonthSnapshot[]
  insuranceTierOptions: SeriesLegendOption[]
  insuranceCompanyOptions: SeriesLegendOption[]
  latestCrossTab: InsuranceCompanyTierCell[]
  backlogDetails: BacklogRawVehicleDetailRow[]
  completedDetails: CompletedSlaRawDetailRow[]
  replacementFleetRaw?: RawTablePayload
  fetchedAt: string
  mockMode: boolean
}

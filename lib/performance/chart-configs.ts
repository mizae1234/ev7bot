import type {
  NumericSeriesKey,
  PerformanceChartSectionConfig,
  PerformanceDomainId,
  RawDatasetKey,
} from './types'

export interface DomainTabDefinition {
  id: PerformanceDomainId
  label: string
  icon: string
  description: string
}

export const PERFORMANCE_DOMAIN_TABS: DomainTabDefinition[] = [
  {
    id: 'all',
    label: 'ภาพรวมทั้งหมด',
    icon: '📈',
    description: 'เปรียบเทียบแนวโน้มส่งมอบ รับคืน งานซ่อม และกรมธรรม์/ภาษี',
  },
  {
    id: 'delivery',
    label: 'ส่งมอบ & สัญญา',
    icon: '🚚',
    description: 'เป้าหมายการส่งมอบเทียบยอดปล่อยจริง แยกรถใหม่และรถมือสอง',
  },
  {
    id: 'retention',
    label: 'รับคืน & ความเสี่ยง',
    icon: '🔄',
    description: 'การรับคืนรถปกติ รถเวียนคนขับ Line Man ยอดยึดรถ และเติบโตสุทธิ',
  },
  {
    id: 'maintenance',
    label: 'ซ่อมบำรุง & อู่',
    icon: '🔧',
    description: 'ใบงานแจ้งซ่อม ซ่อมเสร็จ เวลาซ่อมเฉลี่ย (MTTR) และรถทดแทน',
  },
  {
    id: 'compliance',
    label: 'กรมธรรม์ & ภาษี',
    icon: '🛡️',
    description: 'สถานะประกันภัย พ.ร.บ. ภาษีรถ ภาษีมิเตอร์ และแนวโน้มวันครบกำหนด',
  },
]

export const PERFORMANCE_CHART_SECTIONS: PerformanceChartSectionConfig[] = [
  {
    id: 'delivery-trend',
    domain: 'delivery',
    title: 'ส่งมอบ & สัญญา: เป้าหมายเทียบส่งมอบจริง (Delivery Plan vs Actual)',
    subtitle: 'เปรียบเทียบเป้าหมายส่งมอบ (Plan) ยอดส่งมอบจริงรวม รถใหม่ (New) และรถมือสอง (Used)',
    icon: '🚚',
    badgeText: 'ส่งมอบ & สัญญา',
    showAverageKey: 'deliveryTotal',
    lines: [
      { key: 'deliveryPlan', label: 'เป้าหมายส่งมอบ (Plan)', color: '#6366f1', unit: 'คัน', strokeDasharray: '6 4' },
      { key: 'deliveryTotal', label: 'ส่งมอบสำเร็จรวม (Actual)', color: '#059669', unit: 'คัน' },
      { key: 'deliveryNew', label: 'ส่งมอบรถใหม่ (New)', color: '#0ea5e9', unit: 'คัน' },
      { key: 'deliveryUsed', label: 'ส่งมอบรถมือสอง (Used)', color: '#8b5cf6', unit: 'คัน' },
      {
        key: 'prevDeliveryTotal',
        label: 'ส่งมอบรวมปีก่อน (YoY)',
        color: '#94a3b8',
        unit: 'คัน',
        strokeDasharray: '3 3',
        isYoYSeries: true,
      },
    ],
  },
  {
    id: 'retention-net-growth',
    domain: 'retention',
    title: 'รับคืน & ความเสี่ยง: สมดุลพอร์ตเช่าสุทธิ การคืนรถ และการยึดรถ',
    subtitle: 'เปรียบเทียบการรับคืนรถปกติ รถเวียนคนขับ Line Man ยอดยึดรถคืน และเติบโตสุทธิพอร์ตเช่า (Net)',
    icon: '🔄',
    badgeText: 'รับคืน & ความเสี่ยง',
    showAverageKey: 'netFleetAddition',
    lines: [
      { key: 'deliveryTotal', label: 'ส่งมอบสำเร็จรวม', color: '#10b981', unit: 'คัน', defaultHidden: true },
      { key: 'returnsNormal', label: 'รับคืนรถปกติ (เลิกสัญญา)', color: '#f59e0b', unit: 'คัน' },
      { key: 'returnsLineman', label: 'รถเวียนคนขับ (Line Man)', color: '#06b6d4', unit: 'คัน' },
      { key: 'repossessions', label: 'ยึดรถคืน (Repossess)', color: '#e11d48', unit: 'คัน' },
      { key: 'netFleetAddition', label: 'เติบโตสุทธิพอร์ตเช่า (Net)', color: '#1d4ed8', unit: 'คัน', strokeDasharray: '5 3' },
    ],
  },
  {
    id: 'maintenance-sla-trend',
    domain: 'maintenance',
    title: 'ซ่อมบำรุง & อู่: ใบงานแจ้งซ่อม ซ่อมเสร็จ และเวลาซ่อมเฉลี่ย (MTTR)',
    subtitle: 'เปรียบเทียบเปิดใบงานแจ้งซ่อมใหม่ ซ่อมเสร็จปิดงาน จ่ายรถทดแทนออก และเวลาซ่อมเฉลี่ย (แกนขวา)',
    icon: '🔧',
    badgeText: 'ซ่อมบำรุง & อู่',
    rightAxisUnit: 'วัน',
    showAverageKey: 'repairsCompleted',
    lines: [
      { key: 'repairsReported', label: 'เปิดใบงานแจ้งซ่อมใหม่', color: '#f97316', unit: 'ใบงาน' },
      { key: 'repairsCompleted', label: 'ซ่อมเสร็จปิดงาน', color: '#10b981', unit: 'ใบงาน' },
      { key: 'replacementsOut', label: 'จ่ายรถทดแทนออก', color: '#8b5cf6', unit: 'คัน' },
      { key: 'repairsHeavy', label: 'เคสซ่อมหนัก', color: '#ef4444', unit: 'ใบงาน', defaultHidden: true },
      {
        key: 'avgRepairDays',
        label: 'เวลาซ่อมเฉลี่ย (MTTR)',
        color: '#0284c7',
        unit: 'วัน',
        yAxisId: 'right',
        strokeDasharray: '4 3',
      },
      {
        key: 'prevRepairsCompleted',
        label: 'ซ่อมเสร็จปีก่อน (YoY)',
        color: '#94a3b8',
        unit: 'ใบงาน',
        strokeDasharray: '3 3',
        isYoYSeries: true,
      },
    ],
  },
  {
    id: 'policy-tax-period-trend',
    domain: 'compliance',
    title: 'กรมธรรม์ & ภาษี: ยอดครบกำหนดต่ออายุและอัปเดตเอกสารรายงวด',
    subtitle: 'ติดตามจำนวนรถที่ครบกำหนดประกันภัย พ.ร.บ. ภาษีรถ ภาษีมิเตอร์ และยอดต่ออายุเข้าระบบในแต่ละงวด',
    icon: '🛡️',
    badgeText: 'กรมธรรม์ & ภาษี',
    lines: [
      { key: 'insuranceExpiring', label: 'ครบกำหนดประกันภาคสมัครใจ', color: '#4f46e5', unit: 'คัน' },
      { key: 'actExpiring', label: 'ครบกำหนด พ.ร.บ.', color: '#0ea5e9', unit: 'คัน' },
      { key: 'vehicleTaxExpiring', label: 'ครบกำหนดภาษีรถยนต์', color: '#10b981', unit: 'คัน' },
      { key: 'meterTaxExpiring', label: 'ครบกำหนดภาษีมิเตอร์', color: '#f59e0b', unit: 'คัน' },
      { key: 'policyRenewals', label: 'อัปเดตเอกสารใหม่เข้าระบบ', color: '#059669', unit: 'รายการ', strokeDasharray: '5 3' },
    ],
  },
]

export interface MatrixMetricRowConfig {
  key: NumericSeriesKey
  group: string
  label: string
  unit: string
  aggregation: 'sum' | 'avg'
}

export const MATRIX_METRIC_ROWS: MatrixMetricRowConfig[] = [
  // 1. ส่งมอบ & สัญญา
  { key: 'deliveryPlan', group: 'ส่งมอบ & สัญญา', label: 'เป้าหมายส่งมอบ (Plan)', unit: 'คัน', aggregation: 'sum' },
  { key: 'deliveryTotal', group: 'ส่งมอบ & สัญญา', label: 'ส่งมอบสำเร็จรวม (Actual)', unit: 'คัน', aggregation: 'sum' },
  { key: 'deliveryNew', group: 'ส่งมอบ & สัญญา', label: 'ส่งมอบรถใหม่ (New)', unit: 'คัน', aggregation: 'sum' },
  { key: 'deliveryUsed', group: 'ส่งมอบ & สัญญา', label: 'ส่งมอบรถมือสอง (Used)', unit: 'คัน', aggregation: 'sum' },

  // 2. รับคืน & ความเสี่ยง
  { key: 'returnsNormal', group: 'รับคืน & ความเสี่ยง', label: 'รับคืนรถปกติ (เลิกสัญญา)', unit: 'คัน', aggregation: 'sum' },
  { key: 'returnsLineman', group: 'รับคืน & ความเสี่ยง', label: 'รถเวียนคนขับ (Line Man)', unit: 'คัน', aggregation: 'sum' },
  { key: 'repossessions', group: 'รับคืน & ความเสี่ยง', label: 'ยึดรถคืน (Repossess)', unit: 'คัน', aggregation: 'sum' },
  { key: 'netFleetAddition', group: 'รับคืน & ความเสี่ยง', label: 'เติบโตสุทธิพอร์ตเช่า (Net)', unit: 'คัน', aggregation: 'sum' },

  // 3. ซ่อมบำรุง & อู่
  { key: 'repairsReported', group: 'ซ่อมบำรุง & อู่', label: 'เปิดใบงานแจ้งซ่อมใหม่', unit: 'ใบงาน', aggregation: 'sum' },
  { key: 'repairsCompleted', group: 'ซ่อมบำรุง & อู่', label: 'ซ่อมเสร็จปิดงาน', unit: 'ใบงาน', aggregation: 'sum' },
  { key: 'avgRepairDays', group: 'ซ่อมบำรุง & อู่', label: 'เวลาซ่อมเฉลี่ย (MTTR)', unit: 'วัน', aggregation: 'avg' },
  { key: 'replacementsOut', group: 'ซ่อมบำรุง & อู่', label: 'จ่ายรถทดแทนออก', unit: 'คัน', aggregation: 'sum' },

  // 4. กรมธรรม์ & ภาษี
  { key: 'policyRenewals', group: 'กรมธรรม์ & ภาษี', label: 'อัปเดตกรมธรรม์/ภาษีเข้าระบบ', unit: 'รายการ', aggregation: 'sum' },
  { key: 'insuranceExpiring', group: 'กรมธรรม์ & ภาษี', label: 'ครบกำหนดประกันภาคสมัครใจ', unit: 'คัน', aggregation: 'sum' },
  { key: 'actExpiring', group: 'กรมธรรม์ & ภาษี', label: 'ครบกำหนด พ.ร.บ.', unit: 'คัน', aggregation: 'sum' },
  { key: 'vehicleTaxExpiring', group: 'กรมธรรม์ & ภาษี', label: 'ครบกำหนดภาษีรถยนต์', unit: 'คัน', aggregation: 'sum' },
  { key: 'meterTaxExpiring', group: 'กรมธรรม์ & ภาษี', label: 'ครบกำหนดภาษีมิเตอร์', unit: 'คัน', aggregation: 'sum' },
]

export interface RawDatasetDefinition {
  key: RawDatasetKey
  label: string
  sheetName: string
  icon: string
  description: string
  isSnapshot?: boolean
}

export const RAW_DATASET_DEFINITIONS: RawDatasetDefinition[] = [
  {
    key: 'deliveries',
    label: 'รายการส่งมอบ & สัญญาเช่า (Deliveries Raw)',
    sheetName: 'Raw_Deliveries',
    icon: '🚚',
    description: 'ระดับรายสัญญา: วันนัด/วันส่งมอบจริง รถใหม่/มือสอง ทะเบียน VIN รุ่น โปรเจกต์ บริษัท',
  },
  {
    key: 'returns_repossess',
    label: 'รายการรับคืนรถ & ยึดรถคืน (Returns & Repossess Raw)',
    sheetName: 'Raw_Returns_Repossess',
    icon: '🔄',
    description: 'ระดับรายเคสรับคืนและยึดรถ: ประเภทการคืน เหตุผล เลขไมล์ สถานที่ ทะเบียน VIN รุ่น โปรเจกต์',
  },
  {
    key: 'maintenance',
    label: 'ใบงานซ่อมบำรุง & รถทดแทน (Maintenance Raw)',
    sheetName: 'Raw_Maintenance',
    icon: '🔧',
    description: 'ระดับรายใบงานซ่อม: วันแจ้ง/เริ่ม/ซ่อมเสร็จ จำนวนวันซ่อม อู่ อาการ เคสหนัก/เบา ประกัน และรถทดแทน',
  },
  {
    key: 'maintenance_eom_backlog',
    label: 'รถค้างซ่อม ณ สิ้นเดือน ย้อนหลัง 6 เดือน (Backlog EOM Raw)',
    sheetName: 'Raw_Backlog_EOM_6M',
    icon: '📊',
    description: 'ระดับรายคัน ณ วันสิ้นเดือน 6 เดือนย้อนหลัง: สถานะสัญญา รถทดแทน บริษัทประกัน ชั้นประกัน อู่ และ Project',
    isSnapshot: true,
  },
  {
    key: 'replacements_all',
    label: 'กองรถทดแทนทั้งหมด: ว่าง / ไม่ว่าง / ติดจองแยกโครงการ (Replacement Raw)',
    sheetName: 'Raw_Replacement_Fleet',
    icon: '🚗',
    description: 'ระดับรายคันทั้งกองรถทดแทนและคลังสำรอง: สถานะว่าง/ใช้งาน/ซ่อม/ติดจอง โครงการที่จองให้ และ Project จาก Inventory ทั้งรถทดแทนและรถหลัก',
    isSnapshot: true,
  },
  {
    key: 'policies_tax',
    label: 'ฐานข้อมูลกรมธรรม์ พ.ร.บ. & ภาษีทั้งพอร์ต (Policy & Tax Raw)',
    sheetName: 'Raw_Policies_Tax',
    icon: '🛡️',
    description: 'ระดับรายคันทั้งพอร์ต: เลขกรมธรรม์ บริษัทประกัน วันหมดอายุ สถานะ และวันคงเหลือครบทั้ง 4 หมวด',
    isSnapshot: true,
  },
  {
    key: 'delivery_plan',
    label: 'แผนเป้าหมายการปล่อยรถรายวัน (Delivery Plan Raw)',
    sheetName: 'Raw_Delivery_Plan',
    icon: '📅',
    description: 'ระดับรายวันตามแผน: เป้าปล่อยรถแยกโปรเจกต์และรุ่น (ES, Y490, Y410) สำหรับผูกเทียบ Actual',
  },
]

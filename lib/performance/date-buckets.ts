import type { DateBucketMeta } from './types'

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
]

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

/**
 * Get current date components in Bangkok timezone safely without double offset.
 */
export function getBangkokTodayParts(): { year: number; month: number; day: number; dateStr: string } {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  const [y, m, d] = formatted.split('-').map((v) => parseInt(v, 10))
  return {
    year: y,
    month: m,
    day: d,
    dateStr: formatted,
  }
}

/**
 * Convert a PostgreSQL Timestamptz Date into Bangkok YYYY-MM-DD calendar string.
 */
export function toBangkokDateKey(date: Date | string | null | undefined): string | null {
  if (!date) return null
  const parsed = date instanceof Date ? date : new Date(date)
  if (isNaN(parsed.getTime())) return null

  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatUtcDateStr(utcDate: Date): string {
  return `${utcDate.getUTCFullYear()}-${pad2(utcDate.getUTCMonth() + 1)}-${pad2(utcDate.getUTCDate())}`
}

function parseIsoDateToUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10))
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1))
}

/**
 * Deterministic Monday-anchored week start (matches SQL Server DATEDIFF(day, '19000101', d) % 7).
 */
export function getMondayBucketKey(dateStr: string): string {
  const dt = parseIsoDateToUtc(dateStr)
  const dayOfWeek = dt.getUTCDay() // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const diffToMonday = (dayOfWeek + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - diffToMonday)
  return formatUtcDateStr(dt)
}

export function getMonthBucketKey(dateStr: string): string {
  return dateStr.slice(0, 7)
}

function getIsoWeekNumber(utcDate: Date): number {
  const target = new Date(Date.UTC(utcDate.getUTCFullYear(), utcDate.getUTCMonth(), utcDate.getUTCDate()))
  const dayNum = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1))
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

/**
 * Generate 12 monthly buckets for a target calendar year.
 */
export function buildMonthlyBuckets(year: number): DateBucketMeta[] {
  const buddhistYear = year + 543
  const buckets: DateBucketMeta[] = []

  for (let m = 1; m <= 12; m++) {
    const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate()
    const key = `${year}-${pad2(m)}`
    buckets.push({
      key,
      shortLabel: THAI_MONTHS_SHORT[m - 1],
      fullLabel: `${THAI_MONTHS_FULL[m - 1]} ${buddhistYear}`,
      startDate: `${key}-01`,
      endDate: `${key}-${pad2(lastDay)}`,
    })
  }

  return buckets
}

/**
 * Generate N consecutive Monday-to-Sunday weekly buckets.
 * If selectedYear is the current year, anchors to today's week in Bangkok time.
 * If selectedYear is a past/future year, anchors to the end of that year (Dec 31).
 */
export function buildWeeklyBuckets(year: number, weekCount: number): DateBucketMeta[] {
  const today = getBangkokTodayParts()
  const anchorDateStr = year === today.year ? today.dateStr : `${year}-12-31`
  const latestMondayStr = getMondayBucketKey(anchorDateStr)
  const latestMonday = parseIsoDateToUtc(latestMondayStr)

  const clampedWeeks = Math.min(Math.max(weekCount, 4), 52)
  const buckets: DateBucketMeta[] = []

  for (let i = clampedWeeks - 1; i >= 0; i--) {
    const startUtc = new Date(latestMonday.getTime())
    startUtc.setUTCDate(startUtc.getUTCDate() - i * 7)

    const endUtc = new Date(startUtc.getTime())
    endUtc.setUTCDate(endUtc.getUTCDate() + 6)

    const key = formatUtcDateStr(startUtc)
    const endStr = formatUtcDateStr(endUtc)
    const weekNo = getIsoWeekNumber(startUtc)

    const sDay = startUtc.getUTCDate()
    const sMonthIdx = startUtc.getUTCMonth()
    const eDay = endUtc.getUTCDate()
    const eMonthIdx = endUtc.getUTCMonth()
    const eBuddhistYear = endUtc.getUTCFullYear() + 543

    const shortLabel = `W${pad2(weekNo)} (${sDay} ${THAI_MONTHS_SHORT[sMonthIdx]})`
    const fullLabel =
      sMonthIdx === eMonthIdx
        ? `สัปดาห์ W${pad2(weekNo)}: ${sDay}–${eDay} ${THAI_MONTHS_SHORT[eMonthIdx]} ${eBuddhistYear}`
        : `สัปดาห์ W${pad2(weekNo)}: ${sDay} ${THAI_MONTHS_SHORT[sMonthIdx]} – ${eDay} ${THAI_MONTHS_SHORT[eMonthIdx]} ${eBuddhistYear}`

    buckets.push({
      key,
      shortLabel,
      fullLabel,
      startDate: key,
      endDate: endStr,
    })
  }

  return buckets
}

/**
 * Generate 12-month forward expiry forecast buckets starting from current Bangkok month.
 */
export function buildForward12MonthBuckets(): Array<{
  key: string
  shortLabel: string
  fullLabel: string
  startDate: string
  endDate: string
}> {
  const today = getBangkokTodayParts()
  const result: Array<{
    key: string
    shortLabel: string
    fullLabel: string
    startDate: string
    endDate: string
  }> = []

  for (let offset = 0; offset < 12; offset++) {
    const dt = new Date(Date.UTC(today.year, today.month - 1 + offset, 1))
    const y = dt.getUTCFullYear()
    const m = dt.getUTCMonth() + 1
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const buddhistShort = String(y + 543).slice(-2)
    const key = `${y}-${pad2(m)}`

    result.push({
      key,
      shortLabel: `${THAI_MONTHS_SHORT[m - 1]} ${buddhistShort}`,
      fullLabel: `${THAI_MONTHS_FULL[m - 1]} ${y + 543}`,
      startDate: `${key}-01`,
      endDate: `${key}-${pad2(lastDay)}`,
    })
  }

  return result
}

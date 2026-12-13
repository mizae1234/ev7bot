'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  BacklogMonthSnapshot,
  SeriesLegendOption,
} from '@/lib/performance/maintenance-backlog-types'

interface BacklogChartsGridProps {
  snapshots: BacklogMonthSnapshot[]
  insuranceTierOptions: SeriesLegendOption[]
  insuranceCompanyOptions: SeriesLegendOption[]
  onSelectMonthDrilldown: (monthKey: string, mode: 'backlog' | 'completed') => void
}

interface GenericTooltipEntry {
  name: string
  value: number
  color: string
  dataKey?: string
}

function ChartTooltipBox({
  active,
  payload,
  label,
  unitSuffix = 'คัน',
  isPercentMode = false,
}: {
  active?: boolean
  payload?: Array<GenericTooltipEntry & { payload?: Record<string, unknown> }>
  label?: string
  unitSuffix?: string
  isPercentMode?: boolean
}) {
  if (!active || !payload || payload.length === 0) return null
  const fullLabel = (payload[0]?.payload?.fullLabel as string) || label

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md min-w-[230px]">
      <p className="text-xs font-extrabold text-slate-900 border-b border-slate-100 pb-1.5 mb-2">
        {fullLabel}
      </p>
      <div className="space-y-1">
        {payload.map((entry) => {
          const isDaysLine = entry.dataKey === 'avgCompletedRepairDays'
          const suffix = isDaysLine ? 'วัน' : isPercentMode ? '%' : unitSuffix
          return (
            <div key={entry.name} className="flex items-center justify-between gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-slate-600">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="truncate max-w-[175px]">{entry.name}</span>
              </span>
              <span className="font-bold text-slate-900 whitespace-nowrap">
                {Number(entry.value || 0).toLocaleString()} {suffix}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function BacklogChartsGrid({
  snapshots,
  insuranceTierOptions,
  insuranceCompanyOptions,
  onSelectMonthDrilldown,
}: BacklogChartsGridProps) {
  const [mounted, setMounted] = useState(false)
  const [slaPercentMode, setSlaPercentMode] = useState(false)
  const [insuranceViewMode, setInsuranceViewMode] = useState<'tier' | 'company'>('tier')
  const [selectedCrossTabMonth, setSelectedCrossTabMonth] = useState<string>('')

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (snapshots.length > 0) {
      setSelectedCrossTabMonth(snapshots[snapshots.length - 1].monthKey)
    }
  }, [snapshots])

  // Prepare SLA chart dataset (supports absolute car count OR 100% share view)
  const slaChartData = useMemo(() => {
    return snapshots.map((s) => {
      if (!slaPercentMode) {
        return {
          monthKey: s.monthKey,
          shortLabel: s.shortLabel,
          fullLabel: s.fullLabel,
          d0_7: s.completedWithin7Days,
          d8_14: s.completed8To14Days,
          d15_30: s.completed15To30Days,
          dGt30: s.completedOver30Days,
          avgCompletedRepairDays: s.avgCompletedRepairDays,
        }
      }
      const tot = s.completedTotalCars || 1
      const pct = (v: number) => Math.round((v / tot) * 1000) / 10
      return {
        monthKey: s.monthKey,
        shortLabel: s.shortLabel,
        fullLabel: s.fullLabel,
        d0_7: s.completedTotalCars > 0 ? pct(s.completedWithin7Days) : 0,
        d8_14: s.completedTotalCars > 0 ? pct(s.completed8To14Days) : 0,
        d15_30: s.completedTotalCars > 0 ? pct(s.completed15To30Days) : 0,
        dGt30: s.completedTotalCars > 0 ? pct(s.completedOver30Days) : 0,
        avgCompletedRepairDays: s.avgCompletedRepairDays,
      }
    })
  }, [snapshots, slaPercentMode])

  // Prepare Dynamic Insurance Stacked Chart Dataset
  const activeInsOptions =
    insuranceViewMode === 'tier' ? insuranceTierOptions : insuranceCompanyOptions

  const insuranceChartData = useMemo(() => {
    return snapshots.map((s) => {
      const row: Record<string, string | number> = {
        monthKey: s.monthKey,
        shortLabel: s.shortLabel,
        fullLabel: s.fullLabel,
        totalBacklogCars: s.totalBacklogCars,
      }
      const sourceMap =
        insuranceViewMode === 'tier' ? s.insuranceByTier : s.insuranceByCompany
      for (const opt of activeInsOptions) {
        row[opt.code] = sourceMap[opt.code] || 0
      }
      return row
    })
  }, [snapshots, insuranceViewMode, activeInsOptions])

  const activeCrossSnapshot = useMemo(() => {
    return (
      snapshots.find((s) => s.monthKey === selectedCrossTabMonth) ||
      snapshots[snapshots.length - 1] ||
      null
    )
  }, [snapshots, selectedCrossTabMonth])

  return (
    <div className="space-y-5">
      {/* Row 1: Backlog Ownership/Replacement Trend & Completed SLA 7/14/30/>30 Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Chart 1: EOM Backlog by Contract & Replacement */}
        <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div className="mb-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-lg">🚗</span>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                  งานค้างซ่อม ณ สิ้นเดือน: แยกสถานะสัญญา & รถทดแทน
                </h4>
              </div>
              <span className="px-2.5 py-0.5 rounded-xl bg-amber-50 text-amber-700 text-[11px] font-bold border border-amber-200/80">
                คลิกแท่งกราฟเพื่อดูรายคัน
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              เปรียบเทียบรถค้างซ่อมที่มีสัญญาเช่า (แยกกลุ่มใช้รถทดแทน / ไม่ใช้รถทดแทน) เทียบกับรถไม่มีเจ้าของ ณ วันสิ้นเดือน
            </p>
          </div>

          <div className="h-[300px] w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={snapshots}
                  margin={{ top: 10, right: 12, left: -8, bottom: 4 }}
                  onClick={(state) => {
                    const mk = state?.activePayload?.[0]?.payload?.monthKey
                    if (mk) onSelectMonthDrilldown(mk, 'backlog')
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<ChartTooltipBox unitSuffix="คัน" />} />
                  <Legend wrapperStyle={{ fontSize: '11.5px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="withReplacement"
                    name="มีสัญญา (มีรถทดแทน)"
                    stackId="ownership"
                    fill="#7c3aed"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="contractWithoutReplacement"
                    name="มีสัญญา (ไม่มีรถทดแทน)"
                    stackId="ownership"
                    fill="#0ea5e9"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="noOwner"
                    name="ไม่มีเจ้าของ (รถว่าง/ปรับสภาพ)"
                    stackId="ownership"
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Line
                    type="monotone"
                    dataKey="totalBacklogCars"
                    name="ค้างซ่อมรวมทั้งหมด"
                    stroke="#0f172a"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#0f172a', strokeWidth: 2, stroke: '#ffffff' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-2xl bg-slate-50 animate-pulse" />
            )}
          </div>
        </div>

        {/* Chart 2: Completed Repairs SLA Turnaround (<=7 / 8-14 / 15-30 / >30 days) */}
        <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div className="mb-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-lg">⏱️</span>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                  ซ่อมเสร็จรายเดือน: แยกระยะเวลา 7 / 14 / 30 / &gt;30 วัน
                </h4>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setSlaPercentMode(false)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    !slaPercentMode
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  จำนวนคัน
                </button>
                <button
                  type="button"
                  onClick={() => setSlaPercentMode(true)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    slaPercentMode
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  สัดส่วน %
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              จำนวนรถที่ซ่อมเสร็จในแต่ละเดือน แบ่งตามเวลาซ่อมจริง (ภายใน 7 วัน, 8–14 วัน, 15–30 วัน, เกิน 30 วัน) และเส้นค่าเฉลี่ย MTTR
            </p>
          </div>

          <div className="h-[300px] w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={slaChartData}
                  margin={{ top: 10, right: 12, left: -8, bottom: 4 }}
                  onClick={(state) => {
                    const mk = state?.activePayload?.[0]?.payload?.monthKey
                    if (mk) onSelectMonthDrilldown(mk, 'completed')
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    domain={slaPercentMode ? [0, 100] : ['auto', 'auto']}
                    unit={slaPercentMode ? '%' : ''}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    unit=" วัน"
                    tick={{ fontSize: 11, fill: '#0284c7' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={<ChartTooltipBox unitSuffix="คัน" isPercentMode={slaPercentMode} />}
                  />
                  <Legend wrapperStyle={{ fontSize: '11.5px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="d0_7"
                    name="ภายใน 7 วัน (0–7)"
                    stackId="sla"
                    fill="#10b981"
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="d8_14"
                    name="ภายใน 14 วัน (8–14)"
                    stackId="sla"
                    fill="#0ea5e9"
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="d15_30"
                    name="ภายใน 30 วัน (15–30)"
                    stackId="sla"
                    fill="#f59e0b"
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="dGt30"
                    name="เกิน 30 วัน (>30)"
                    stackId="sla"
                    fill="#ef4444"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="avgCompletedRepairDays"
                    name="เวลาซ่อมเฉลี่ย (วัน)"
                    stroke="#0284c7"
                    strokeWidth={2.2}
                    strokeDasharray="4 3"
                    dot={{ r: 3.5, fill: '#0284c7' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-2xl bg-slate-50 animate-pulse" />
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Insurance Breakdown (Tier ชั้น 1/ชั้น 3 vs Company) + Monthly Company × Tier Cross-Tab */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left 7 cols: Dynamic Insurance Stacked Chart */}
        <div className="xl:col-span-7 rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div className="mb-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-lg">🛡️</span>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                  ประกันภัยของรถค้างซ่อม ณ สิ้นเดือน (ชั้นประกัน & บริษัทประกัน)
                </h4>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setInsuranceViewMode('tier')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    insuranceViewMode === 'tier'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แยกชั้นประกัน (ชั้น 1 / ชั้น 3)
                </button>
                <button
                  type="button"
                  onClick={() => setInsuranceViewMode('company')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    insuranceViewMode === 'company'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แยกบริษัทประกัน
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {insuranceViewMode === 'tier'
                ? 'ดึงประเภทกรมธรรม์ภาคสมัครใจจากฐานข้อมูลจริง (เช่น ประกันภัยชั้น 1, ชั้น 3, 2+/3+) ของรถที่ค้างซ่อม ณ วันสิ้นเดือน'
                : 'ดึงรายชื่อบริษัทประกันจากใบงานซ่อมและฐานข้อมูลกรมธรรม์รถที่กำลังซ่อมอยู่ ณ วันสิ้นเดือน'}
            </p>
          </div>

          <div className="h-[290px] w-full">
            {mounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={insuranceChartData}
                  margin={{ top: 10, right: 12, left: -8, bottom: 4 }}
                  onClick={(state) => {
                    const mk = state?.activePayload?.[0]?.payload?.monthKey as string | undefined
                    if (mk) {
                      setSelectedCrossTabMonth(mk)
                      onSelectMonthDrilldown(mk, 'backlog')
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<ChartTooltipBox unitSuffix="คัน" />} />
                  <Legend wrapperStyle={{ fontSize: '11.5px', paddingTop: '8px' }} />
                  {activeInsOptions.map((opt, idx) => (
                    <Bar
                      key={opt.code}
                      dataKey={opt.code}
                      name={opt.label}
                      stackId="ins"
                      fill={opt.color}
                      radius={
                        idx === activeInsOptions.length - 1 ? [6, 6, 0, 0] : [0, 0, 0, 0]
                      }
                      maxBarSize={44}
                      className="cursor-pointer"
                    />
                  ))}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-2xl bg-slate-50 animate-pulse" />
            )}
          </div>
        </div>

        {/* Right 5 cols: Company × Tier Cross-Tab Breakdown for Selected Month */}
        <div className="xl:col-span-5 rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <div>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                  แจกแจง บริษัทประกัน × ชั้นประกัน
                </h4>
                <p className="text-[11.5px] text-slate-500">
                  ดูคู่บริษัทและประเภทกรมธรรม์ของรถค้างซ่อมในงวดที่เลือก
                </p>
              </div>
              <select
                value={activeCrossSnapshot?.monthKey || ''}
                onChange={(e) => setSelectedCrossTabMonth(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {snapshots.map((s) => (
                  <option key={s.monthKey} value={s.monthKey}>
                    {s.shortLabel} ({s.totalBacklogCars} คัน)
                  </option>
                ))}
              </select>
            </div>

            {activeCrossSnapshot && activeCrossSnapshot.insuranceCrossTab.length > 0 ? (
              <div className="space-y-2 max-h-[255px] overflow-y-auto pr-1">
                {activeCrossSnapshot.insuranceCrossTab.map((cell) => {
                  const pct =
                    activeCrossSnapshot.totalBacklogCars > 0
                      ? Math.round((cell.count / activeCrossSnapshot.totalBacklogCars) * 1000) / 10
                      : 0
                  return (
                    <div
                      key={`${cell.companyCode}-${cell.tierCode}`}
                      className="rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-slate-800 truncate">
                            {cell.companyLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200/70 text-indigo-700 text-[10.5px] font-bold whitespace-nowrap">
                            {cell.tierLabel}
                          </span>
                        </div>
                        <div className="text-right whitespace-nowrap">
                          <span className="font-black text-slate-900">
                            {cell.count.toLocaleString()}
                          </span>
                          <span className="text-slate-500 ml-1">คัน ({pct}%)</span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500"
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-slate-400">
                ไม่มีรายการรถค้างซ่อมในงวดนี้
              </div>
            )}
          </div>

          {activeCrossSnapshot && (
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>มีเลขเคลมระบุบนใบงานซ่อม:</span>
              <span className="font-extrabold text-emerald-700">
                {activeCrossSnapshot.hasClaimNumberCount.toLocaleString()} /{' '}
                {activeCrossSnapshot.totalBacklogCars.toLocaleString()} คัน
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

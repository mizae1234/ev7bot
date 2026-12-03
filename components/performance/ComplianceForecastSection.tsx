'use client'

import React, { useEffect, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CompliancePillarStat, PerformanceReportResponse } from '@/lib/performance/types'

interface ComplianceForecastSectionProps {
  pillars: CompliancePillarStat[]
  forecastSeries: PerformanceReportResponse['expiryForecastSeries']
}

const FORECAST_LINES = [
  { key: 'insuranceExpiring', label: 'ประกันภาคสมัครใจ', color: '#4f46e5' },
  { key: 'actExpiring', label: 'พ.ร.บ.', color: '#0ea5e9' },
  { key: 'vehicleTaxExpiring', label: 'ภาษีรถยนต์', color: '#10b981' },
  { key: 'meterTaxExpiring', label: 'ภาษีมิเตอร์', color: '#f59e0b' },
] as const

interface ForecastTooltipPayload {
  name: string
  value: number
  color: string
  payload: PerformanceReportResponse['expiryForecastSeries'][number]
}

function ForecastTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: ForecastTooltipPayload[]
}) {
  if (!active || !payload || payload.length === 0) return null
  const pt = payload[0]?.payload

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md min-w-[210px]">
      <p className="text-xs font-extrabold text-slate-900 border-b border-slate-100 pb-1.5 mb-2">
        ครบกำหนดเดือน {pt?.fullLabel}
      </p>
      <div className="space-y-1">
        {payload.map((item) => (
          <div key={item.name} className="flex items-center justify-between gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
              {item.name}
            </span>
            <span className="font-bold text-slate-900">{Number(item.value || 0).toLocaleString()} คัน</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ComplianceForecastSection({
  pillars,
  forecastSeries,
}: ComplianceForecastSectionProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left: 12-Month Forward Expiry Forecast Line Chart */}
      <div className="xl:col-span-7 rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
        <div className="mb-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-lg">🛡️</span>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                คาดการณ์ภาระงานต่ออายุเอกสารล่วงหน้า 12 เดือน (Expiry Forecast)
              </h3>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-bold border border-indigo-200/70">
              Forward 12 Months
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            จำนวนรถที่จะครบกำหนดต่ออายุประกัน พ.ร.บ. ภาษีรถ และภาษีมิเตอร์รายเดือน เพื่อวางแผนงบประมาณและทีมงานล่วงหน้า
          </p>
        </div>

        <div className="h-72 w-full">
          {!mounted ? (
            <div className="h-full w-full rounded-2xl bg-slate-100/70 animate-pulse" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecastSeries} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="shortLabel"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
                />
                <Tooltip content={<ForecastTooltip />} />
                <Legend
                  verticalAlign="top"
                  height={32}
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 11.5 }}
                />
                {FORECAST_LINES.map((line) => (
                  <Line
                    key={line.key}
                    type="monotone"
                    name={line.label}
                    dataKey={line.key}
                    stroke={line.color}
                    strokeWidth={2.6}
                    dot={{ r: 3.5, strokeWidth: 2, fill: '#ffffff' }}
                    activeDot={{ r: 5.5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Right: 4-Pillar Compliance Health Scorecard */}
      <div className="xl:col-span-5 rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
        <div className="mb-4">
          <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
            สถานะความคุ้มครองและภาษีปัจจุบัน (Compliance Health)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            สัดส่วนความพร้อมใช้งานของเอกสารสำคัญประจำรถทั้ง 4 หมวดหมู่
          </p>
        </div>

        <div className="space-y-4">
          {pillars.map((p) => {
            const total = Math.max(
              p.active + p.expiring60 + p.expiring30 + p.expired + p.missing,
              1
            )
            return (
              <div key={p.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">{p.label}</span>
                  <span
                    className={`font-black px-2 py-0.5 rounded-lg border text-[11px] ${
                      p.coverageRate >= 90
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : p.coverageRate >= 75
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    คุ้มครองปกติ {p.coverageRate}%
                  </span>
                </div>

                {/* Stacked Bar */}
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  <div
                    style={{ width: `${(p.active / total) * 100}%` }}
                    className="bg-emerald-500 h-full"
                    title={`ปกติ: ${p.active.toLocaleString()} คัน`}
                  />
                  <div
                    style={{ width: `${(p.expiring60 / total) * 100}%` }}
                    className="bg-sky-400 h-full"
                    title={`ใกล้หมด 31–60 วัน: ${p.expiring60.toLocaleString()} คัน`}
                  />
                  <div
                    style={{ width: `${(p.expiring30 / total) * 100}%` }}
                    className="bg-amber-400 h-full"
                    title={`ใกล้หมด ≤30 วัน: ${p.expiring30.toLocaleString()} คัน`}
                  />
                  <div
                    style={{ width: `${(p.expired / total) * 100}%` }}
                    className="bg-rose-500 h-full"
                    title={`หมดอายุแล้ว: ${p.expired.toLocaleString()} คัน`}
                  />
                  <div
                    style={{ width: `${(p.missing / total) * 100}%` }}
                    className="bg-slate-300 h-full"
                    title={`ไม่มีข้อมูล: ${p.missing.toLocaleString()} คัน`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-500">
                  <span>
                    🟢 ปกติ: <strong className="text-slate-700">{p.active.toLocaleString()}</strong>
                  </span>
                  <span>
                    🟡 ≤30 วัน: <strong className="text-amber-700">{p.expiring30.toLocaleString()}</strong>
                  </span>
                  <span>
                    🔴 หมดอายุ: <strong className="text-rose-600">{p.expired.toLocaleString()}</strong>
                  </span>
                  <span>
                    ⚪ ขาดข้อมูล: <strong className="text-slate-600">{p.missing.toLocaleString()}</strong>
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

'use client'

import React from 'react'
import type { CategoryBreakdownItem, GaragePerformanceRow } from '@/lib/performance/types'

interface OperationalInsightsGridProps {
  garageScorecard: GaragePerformanceRow[]
  problemBreakdown: CategoryBreakdownItem[]
  returnReasonBreakdown: CategoryBreakdownItem[]
}

function BreakdownCard({
  title,
  subtitle,
  icon,
  items,
  barColorClass,
}: {
  title: string
  subtitle: string
  icon: string
  items: CategoryBreakdownItem[]
  barColorClass: string
}) {
  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <span className="text-lg">{icon}</span>
          <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>

      {items.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">ไม่มีข้อมูลในช่วงเวลาที่เลือก</div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.code + item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-slate-700 truncate">{item.label}</span>
                <span className="font-bold text-slate-900 shrink-0">
                  {item.count.toLocaleString()}{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({item.sharePercent}%)
                  </span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, Math.max(2, item.sharePercent))}%` }}
                  className={`h-full rounded-full ${barColorClass}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function OperationalInsightsGrid({
  garageScorecard,
  problemBreakdown,
  returnReasonBreakdown,
}: OperationalInsightsGridProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Garage / Service Center Benchmarking */}
      <div className="xl:col-span-6 rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs">
        <div className="flex items-start justify-between gap-2 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg">🏆</span>
              <h3 className="text-base font-extrabold text-slate-900">
                จัดอันดับประสิทธิภาพอู่และศูนย์บริการ (Garage SLA Scorecard)
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              เปรียบเทียบยอดซ่อมเสร็จในงวด งานค้างซ่อมปัจจุบัน เคสหนัก และเวลาซ่อมเฉลี่ย (MTTR)
            </p>
          </div>
        </div>

        {garageScorecard.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">ไม่มีข้อมูลใบงานซ่อมในช่วงเวลานี้</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                  <th className="py-2.5 pr-3 font-bold">ศูนย์บริการ / อู่ซ่อม</th>
                  <th className="py-2.5 px-2.5 font-bold text-right">ปิดจบในงวด</th>
                  <th className="py-2.5 px-2.5 font-bold text-right">ค้างซ่อม</th>
                  <th className="py-2.5 px-2.5 font-bold text-right">เคสหนัก</th>
                  <th className="py-2.5 pl-2.5 font-bold text-right">เฉลี่ย (MTTR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {garageScorecard.map((g, idx) => {
                  const days = g.avgRepairDays
                  const slaBadge =
                    days === null
                      ? 'bg-slate-100 text-slate-500'
                      : days <= 7
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : days <= 14
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'

                  return (
                    <tr key={g.locationCode + idx} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-600 mr-2">
                          {idx + 1}
                        </span>
                        {g.locationName}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-black text-emerald-700">
                        {g.completedCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold text-amber-700">
                        {g.pendingCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-slate-600">
                        {g.heavyCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 pl-2.5 text-right">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${slaBadge}`}>
                          {days !== null ? `${days} วัน` : '-'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right Column: Problem Pareto & Return Reasons */}
      <div className="xl:col-span-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5">
        <BreakdownCard
          title="สัดส่วนสาเหตุการแจ้งซ่อม (Problem Pareto)"
          subtitle="จำแนกตามประเภทปัญหาของใบงานที่เปิดในช่วงเวลาที่เลือก"
          icon="🛠️"
          items={problemBreakdown}
          barColorClass="bg-gradient-to-r from-orange-500 to-rose-500"
        />

        <BreakdownCard
          title="สาเหตุการรับคืนรถยนต์ (Return Reasons)"
          subtitle="วิเคราะห์สัดส่วนเหตุผลที่ผู้เช่าส่งคืนรถหรือเวียนคนขับ"
          icon="📋"
          items={returnReasonBreakdown}
          barColorClass="bg-gradient-to-r from-sky-500 to-indigo-500"
        />
      </div>
    </div>
  )
}

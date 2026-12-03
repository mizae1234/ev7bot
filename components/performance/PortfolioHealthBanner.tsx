'use client'

import React from 'react'
import type { PortfolioLiveSnapshot } from '@/lib/performance/types'

interface PortfolioHealthBannerProps {
  snapshot: PortfolioLiveSnapshot
}

interface AllocationSegment {
  label: string
  count: number
  colorClass: string
  dotClass: string
}

export function PortfolioHealthBanner({ snapshot }: PortfolioHealthBannerProps) {
  const total = Math.max(snapshot.totalFleet, 1)

  const segments: AllocationSegment[] = [
    {
      label: 'เช่าวิ่งบนถนนจริง',
      count: snapshot.onRentOnRoad,
      colorClass: 'bg-emerald-500',
      dotClass: 'bg-emerald-500',
    },
    {
      label: 'รถทดแทนใช้งาน',
      count: snapshot.replacementActive,
      colorClass: 'bg-teal-400',
      dotClass: 'bg-teal-400',
    },
    {
      label: 'พร้อมปล่อย (ใหม่/มือสอง/สำรอง)',
      count: snapshot.availableNew + snapshot.availableUsed + snapshot.replacementReady,
      colorClass: 'bg-sky-500',
      dotClass: 'bg-sky-500',
    },
    {
      label: 'อยู่ในซ่อมบำรุง',
      count: snapshot.inMaintenanceTotal,
      colorClass: 'bg-rose-500',
      dotClass: 'bg-rose-500',
    },
    {
      label: 'เตรียมผลิต / รอรับรถ',
      count: snapshot.productionPipeline,
      colorClass: 'bg-violet-500',
      dotClass: 'bg-violet-500',
    },
  ]

  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white/90 p-4 sm:p-5 shadow-xs">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-xl shrink-0">
            ⚡
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                สุขภาพพอร์ตรถยนต์ปัจจุบัน (Live Asset Utilization)
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
                อัตราวิ่งบนถนน {snapshot.utilizationRate}%
              </span>
            </div>
            <p className="text-xs text-slate-500">
              พอร์ตรวม {snapshot.totalFleet.toLocaleString()} คัน • วิ่งใช้งานจริงบนถนน{' '}
              <span className="font-bold text-emerald-700">{snapshot.activeOnRoad.toLocaleString()} คัน</span>{' '}
              (พร้อมปล่อยทันที {(snapshot.availableNew + snapshot.availableUsed).toLocaleString()} คัน)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-200/70 text-sky-800">
            รถใหม่พร้อมส่ง: <span className="font-black">{snapshot.availableNew.toLocaleString()}</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200/70 text-indigo-800">
            มือสองพร้อมส่ง: <span className="font-black">{snapshot.availableUsed.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Stacked Allocation Bar */}
      <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden flex">
        {segments.map((seg) => {
          const widthPct = Math.max(0, Math.min(100, (seg.count / total) * 100))
          if (widthPct <= 0) return null
          return (
            <div
              key={seg.label}
              style={{ width: `${widthPct}%` }}
              title={`${seg.label}: ${seg.count.toLocaleString()} คัน (${widthPct.toFixed(1)}%)`}
              className={`${seg.colorClass} h-full transition-all duration-500 first:rounded-l-full last:rounded-r-full`}
            />
          )
        })}
      </div>

      {/* Legend Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-3">
        {segments.map((seg) => {
          const pct = snapshot.totalFleet > 0 ? ((seg.count / total) * 100).toFixed(1) : '0.0'
          return (
            <div
              key={seg.label}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${seg.dotClass}`} />
                <span className="text-slate-600 truncate text-[11px] font-medium">{seg.label}</span>
              </div>
              <span className="font-bold text-slate-900 shrink-0 text-[11px]">
                {seg.count.toLocaleString()}{' '}
                <span className="text-[10px] font-normal text-slate-400">({pct}%)</span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

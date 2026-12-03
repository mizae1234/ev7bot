'use client'

import React, { useEffect, useState } from 'react'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import type {
  PeriodGranularity,
  PeriodKpiComparison,
  PerformanceTimeSeriesPoint,
} from '@/lib/performance/types'

interface ExecutiveScorecardGridProps {
  kpis: PeriodKpiComparison[]
  series: PerformanceTimeSeriesPoint[]
  granularity: PeriodGranularity
}

const ACCENT_STYLES: Record<
  PeriodKpiComparison['accent'],
  { border: string; iconBg: string; lineHex: string }
> = {
  emerald: {
    border: 'border-emerald-200/80',
    iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    lineHex: '#059669',
  },
  indigo: {
    border: 'border-indigo-200/80',
    iconBg: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
    lineHex: '#4f46e5',
  },
  sky: {
    border: 'border-sky-200/80',
    iconBg: 'bg-sky-50 text-sky-700 border-sky-200/70',
    lineHex: '#0284c7',
  },
  rose: {
    border: 'border-rose-200/80',
    iconBg: 'bg-rose-50 text-rose-700 border-rose-200/70',
    lineHex: '#e11d48',
  },
  amber: {
    border: 'border-amber-200/80',
    iconBg: 'bg-amber-50 text-amber-700 border-amber-200/70',
    lineHex: '#d97706',
  },
  violet: {
    border: 'border-violet-200/80',
    iconBg: 'bg-violet-50 text-violet-700 border-violet-200/70',
    lineHex: '#7c3aed',
  },
}

function getDeltaBadge(kpi: PeriodKpiComparison, granularity: PeriodGranularity) {
  const tag = granularity === 'monthly' ? 'MoM' : 'WoW'
  if (kpi.deltaPercent === null || kpi.deltaPercent === 0) {
    return {
      text: `0% ${tag}`,
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    }
  }

  const isIncrease = kpi.deltaPercent > 0
  const isFavorable =
    kpi.positiveDirection === 'neutral'
      ? true
      : kpi.positiveDirection === 'up'
        ? isIncrease
        : !isIncrease

  const sign = isIncrease ? '+' : ''
  return {
    text: `${sign}${kpi.deltaPercent}% ${tag}`,
    className: isFavorable
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-rose-50 text-rose-700 border-rose-200',
  }
}

export function ExecutiveScorecardGrid({
  kpis,
  series,
  granularity,
}: ExecutiveScorecardGridProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
      {kpis.map((kpi) => {
        const theme = ACCENT_STYLES[kpi.accent]
        const badge = getDeltaBadge(kpi, granularity)

        return (
          <div
            key={kpi.id}
            className={`rounded-3xl border ${theme.border} bg-white/95 p-4 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between gap-3`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-2xl border flex items-center justify-center text-lg shrink-0 ${theme.iconBg}`}
                >
                  {kpi.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-700 truncate">{kpi.label}</p>
                  <p className="text-[11px] text-slate-400 truncate">{kpi.subLabel}</p>
                </div>
              </div>

              <span
                className={`shrink-0 px-2 py-0.5 rounded-lg text-[10.5px] font-bold border ${badge.className}`}
                title={`งวดล่าสุด ${kpi.latestValue.toLocaleString()} เทียบงวดก่อน ${kpi.previousValue.toLocaleString()} ${kpi.unit}`}
              >
                {badge.text}
              </span>
            </div>

            <div className="flex items-end justify-between gap-3 pt-1">
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-black text-slate-900 tracking-tight">
                    {kpi.periodTotal > 0 && kpi.id === 'net-fleet-growth'
                      ? `+${kpi.periodTotal.toLocaleString()}`
                      : kpi.periodTotal.toLocaleString()}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">{kpi.unit}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  งวดล่าสุด:{' '}
                  <span className="font-semibold text-slate-600">
                    {kpi.latestValue.toLocaleString()} {kpi.unit}
                  </span>
                </p>
              </div>

              {/* Mini Sparkline */}
              <div className="w-28 h-11 shrink-0">
                {mounted && series.length > 1 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={series}>
                      <Line
                        type="monotone"
                        dataKey={kpi.sparklineKey}
                        stroke={theme.lineHex}
                        strokeWidth={2.2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="w-full h-full rounded-lg bg-slate-50" />
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

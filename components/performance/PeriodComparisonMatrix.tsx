'use client'

import React, { useState } from 'react'
import { MATRIX_METRIC_ROWS } from '@/lib/performance/chart-configs'
import { getBangkokTodayParts } from '@/lib/performance/date-buckets'
import type { PerformanceTimeSeriesPoint, PeriodGranularity } from '@/lib/performance/types'

interface PeriodComparisonMatrixProps {
  series: PerformanceTimeSeriesPoint[]
  granularity: PeriodGranularity
}

export function PeriodComparisonMatrix({ series, granularity }: PeriodComparisonMatrixProps) {
  const [expanded, setExpanded] = useState(true)
  const todayStr = getBangkokTodayParts().dateStr

  const elapsedIndices = series
    .map((pt, idx) => (pt.startDate <= todayStr ? idx : -1))
    .filter((idx) => idx >= 0)
  const latestIdx = elapsedIndices.length > 0 ? elapsedIndices[elapsedIndices.length - 1] : series.length - 1
  const prevIdx = latestIdx > 0 ? latestIdx - 1 : -1

  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">📑</span>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
              ตารางเปรียบเทียบตัวเลขทุกมิติรายงวด (Executive Period Matrix)
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            สรุปตัวเลขราย{granularity === 'monthly' ? 'เดือน' : 'สัปดาห์'}ครบทุกด้านในตารางเดียว พร้อมยอดรวมและอัตราเปลี่ยนแปลงงวดล่าสุด
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-200 transition cursor-pointer"
        >
          {expanded ? 'ซ่อนตารางสรุป ▲' : 'แสดงตารางสรุป ▼'}
        </button>
      </div>

      {expanded && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="sticky left-0 z-10 bg-slate-50 py-3 px-3.5 text-left font-extrabold min-w-[210px] border-r border-slate-200">
                  ตัวชี้วัด (Metric)
                </th>
                {series.map((pt, idx) => (
                  <th
                    key={pt.key}
                    title={pt.fullLabel}
                    className={`py-3 px-2.5 text-right font-bold whitespace-nowrap min-w-[76px] ${
                      idx === latestIdx ? 'bg-emerald-50/70 text-emerald-800' : ''
                    }`}
                  >
                    {pt.shortLabel}
                  </th>
                ))}
                <th className="py-3 px-3 text-right font-extrabold bg-slate-100/80 text-slate-900 whitespace-nowrap border-l border-slate-200">
                  รวม / เฉลี่ย
                </th>
                <th className="py-3 px-3 text-right font-extrabold bg-slate-100/80 text-slate-900 whitespace-nowrap">
                  {granularity === 'monthly' ? 'MoM ล่าสุด' : 'WoW ล่าสุด'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MATRIX_METRIC_ROWS.map((rowCfg, rIdx) => {
                const prevGroup = rIdx > 0 ? MATRIX_METRIC_ROWS[rIdx - 1].group : null
                const isNewGroup = rowCfg.group !== prevGroup

                const values = series.map((pt) => Number(pt[rowCfg.key] || 0))
                const nonZeroElapsed = series
                  .filter((pt) => pt.startDate <= todayStr)
                  .map((pt) => Number(pt[rowCfg.key] || 0))

                const summaryValue =
                  rowCfg.aggregation === 'sum'
                    ? values.reduce((a, b) => a + b, 0)
                    : nonZeroElapsed.length > 0
                      ? Math.round(
                          (nonZeroElapsed.reduce((a, b) => a + b, 0) / nonZeroElapsed.length) * 10
                        ) / 10
                      : 0

                const latestVal = latestIdx >= 0 ? values[latestIdx] : 0
                const prevVal = prevIdx >= 0 ? values[prevIdx] : 0
                const deltaPct =
                  prevIdx >= 0 && prevVal !== 0
                    ? Math.round(((latestVal - prevVal) / Math.abs(prevVal)) * 1000) / 10
                    : null

                return (
                  <React.Fragment key={rowCfg.key}>
                    {isNewGroup && (
                      <tr className="bg-emerald-50/40">
                        <td
                          colSpan={series.length + 3}
                          className="py-1.5 px-3.5 text-[11px] font-extrabold text-emerald-800 uppercase tracking-wider"
                        >
                          {rowCfg.group}
                        </td>
                      </tr>
                    )}
                    <tr className="hover:bg-slate-50/80 transition-colors">
                      <td className="sticky left-0 z-10 bg-white py-2.5 px-3.5 font-semibold text-slate-800 border-r border-slate-100 whitespace-nowrap">
                        {rowCfg.label}{' '}
                        <span className="text-[10px] font-normal text-slate-400">({rowCfg.unit})</span>
                      </td>

                      {values.map((val, cIdx) => {
                        const isNetNegative = rowCfg.key === 'netFleetAddition' && val < 0
                        return (
                          <td
                            key={series[cIdx].key}
                            className={`py-2.5 px-2.5 text-right tabular-nums ${
                              cIdx === latestIdx ? 'bg-emerald-50/40 font-bold' : ''
                            } ${
                              isNetNegative
                                ? 'text-rose-600 font-semibold'
                                : val === 0
                                  ? 'text-slate-300'
                                  : 'text-slate-700'
                            }`}
                          >
                            {val.toLocaleString()}
                          </td>
                        )
                      })}

                      <td className="py-2.5 px-3 text-right font-black text-slate-900 bg-slate-50/70 border-l border-slate-100 tabular-nums whitespace-nowrap">
                        {summaryValue.toLocaleString()}
                        {rowCfg.aggregation === 'avg' ? ' (เฉลี่ย)' : ''}
                      </td>

                      <td className="py-2.5 px-3 text-right bg-slate-50/70 whitespace-nowrap">
                        {deltaPct === null ? (
                          <span className="text-slate-400">-</span>
                        ) : (
                          <span
                            className={`font-bold ${
                              deltaPct > 0
                                ? 'text-emerald-600'
                                : deltaPct < 0
                                  ? 'text-rose-600'
                                  : 'text-slate-500'
                            }`}
                          >
                            {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                          </span>
                        )}
                      </td>
                    </tr>
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

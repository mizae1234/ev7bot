'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getBangkokTodayParts } from '@/lib/performance/date-buckets'
import type {
  ChartLineSeriesConfig,
  NumericSeriesKey,
  PerformanceChartSectionConfig,
  PerformanceTimeSeriesPoint,
  PeriodGranularity,
} from '@/lib/performance/types'

interface MultiLineTrendChartProps {
  config: PerformanceChartSectionConfig
  data: PerformanceTimeSeriesPoint[]
  granularity: PeriodGranularity
  showYoY: boolean
}

interface RechartsPayloadEntry {
  dataKey: string
  name: string
  value: number
  color: string
  payload: PerformanceTimeSeriesPoint
}

interface TrendTooltipProps {
  active?: boolean
  payload?: RechartsPayloadEntry[]
  linesMap: Map<string, ChartLineSeriesConfig>
  data: PerformanceTimeSeriesPoint[]
  granularity: PeriodGranularity
}

function TrendCustomTooltip({
  active,
  payload,
  linesMap,
  data,
  granularity,
}: TrendTooltipProps) {
  if (!active || !payload || payload.length === 0) return null

  const currentPoint = payload[0]?.payload
  if (!currentPoint) return null

  const currentIdx = data.findIndex((d) => d.key === currentPoint.key)
  const prevPoint = currentIdx > 0 ? data[currentIdx - 1] : null
  const deltaSuffix = granularity === 'monthly' ? 'MoM' : 'WoW'

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md min-w-[230px]">
      <div className="border-b border-slate-100 pb-2 mb-2">
        <p className="text-xs font-extrabold text-slate-900">{currentPoint.fullLabel}</p>
        <p className="text-[10.5px] text-slate-400">
          {currentPoint.startDate} ถึง {currentPoint.endDate}
        </p>
      </div>

      <div className="space-y-1.5">
        {payload.map((entry) => {
          const lineCfg = linesMap.get(entry.dataKey)
          const unit = lineCfg?.unit || ''
          const val = Number(entry.value ?? 0)

          let deltaNode: React.ReactNode = null
          if (prevPoint && !lineCfg?.isYoYSeries) {
            const prevVal = Number(prevPoint[entry.dataKey as NumericSeriesKey] ?? 0)
            if (prevVal !== 0) {
              const pct = Math.round(((val - prevVal) / Math.abs(prevVal)) * 1000) / 10
              const sign = pct > 0 ? '+' : ''
              deltaNode = (
                <span
                  className={`ml-1.5 text-[10px] font-bold ${
                    pct > 0 ? 'text-emerald-600' : pct < 0 ? 'text-rose-600' : 'text-slate-400'
                  }`}
                >
                  ({sign}{pct}% {deltaSuffix})
                </span>
              )
            }
          }

          return (
            <div key={entry.dataKey} className="flex items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="text-slate-600 truncate">{entry.name}</span>
              </div>
              <div className="font-bold text-slate-900 shrink-0">
                {val.toLocaleString()} {unit}
                {deltaNode}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function MultiLineTrendChart({
  config,
  data,
  granularity,
  showYoY,
}: MultiLineTrendChartProps) {
  const [mounted, setMounted] = useState(false)

  // Initialize hidden state from defaultHidden in config
  const [hiddenKeys, setHiddenKeys] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const line of config.lines) {
      if (line.defaultHidden) {
        initial[line.key] = true
      }
    }
    return initial
  })

  useEffect(() => {
    setMounted(true)
  }, [])

  const availableLines = useMemo(() => {
    return config.lines.filter((line) => {
      if (line.isYoYSeries) {
        return granularity === 'monthly' && showYoY
      }
      return true
    })
  }, [config.lines, granularity, showYoY])

  const linesMap = useMemo(() => {
    const m = new Map<string, ChartLineSeriesConfig>()
    for (const l of availableLines) {
      m.set(l.key, l)
    }
    return m
  }, [availableLines])

  const hasRightAxis = useMemo(
    () => availableLines.some((l) => l.yAxisId === 'right' && !hiddenKeys[l.key]),
    [availableLines, hiddenKeys]
  )

  // Compute average reference value across elapsed periods only
  const averageValue = useMemo(() => {
    if (!config.showAverageKey) return null
    const todayStr = getBangkokTodayParts().dateStr
    const elapsed = data.filter((d) => d.startDate <= todayStr)
    if (elapsed.length === 0) return null
    const sum = elapsed.reduce((acc, item) => acc + Number(item[config.showAverageKey!] || 0), 0)
    return Math.round((sum / elapsed.length) * 10) / 10
  }, [config.showAverageKey, data])

  const toggleLine = (key: string) => {
    setHiddenKeys((prev) => ({
      ...prev,
      [key]: !prev[key],
    }))
  }

  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-xs flex flex-col justify-between">
      {/* Header */}
      <div className="space-y-3 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-lg">{config.icon}</span>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                {config.title}
              </h3>
            </div>
            <p className="text-xs text-slate-500">{config.subtitle}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {averageValue !== null && (
              <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-600 text-[11px] font-semibold border border-slate-200/80">
                เฉลี่ย/งวด: <strong className="text-slate-900">{averageValue.toLocaleString()}</strong>
              </span>
            )}
            <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200/70">
              {config.badgeText}
            </span>
          </div>
        </div>

        {/* Interactive Toggleable Series Legend Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {availableLines.map((line) => {
            const isHidden = !!hiddenKeys[line.key]
            return (
              <button
                key={line.key}
                type="button"
                onClick={() => toggleLine(line.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                  isHidden
                    ? 'bg-slate-50 text-slate-400 border-slate-200 opacity-60 line-through'
                    : 'bg-white text-slate-700 border-slate-200/90 shadow-2xs hover:border-slate-300'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: isHidden ? '#cbd5e1' : line.color }}
                />
                <span>{line.label}</span>
                {line.yAxisId === 'right' && (
                  <span className="text-[9.5px] px-1 rounded bg-slate-100 text-slate-500">
                    แกนขวา
                  </span>
                )}
              </button>
            )
          })}
          <span className="text-[10.5px] text-slate-400 ml-auto hidden sm:inline">
            * คลิกปุ่มชื่อเส้นเพื่อซ่อน/แสดงเปรียบเทียบ
          </span>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="h-80 w-full">
        {!mounted ? (
          <div className="h-full w-full rounded-2xl bg-slate-100/70 animate-pulse" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 10, right: hasRightAxis ? 8 : 12, left: -16, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="shortLabel"
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="left"
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
              />
              {hasRightAxis && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickLine={false}
                  axisLine={false}
                  unit={config.rightAxisUnit ? ` ${config.rightAxisUnit}` : ''}
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
                />
              )}

              <Tooltip
                content={
                  <TrendCustomTooltip
                    linesMap={linesMap}
                    data={data}
                    granularity={granularity}
                  />
                }
              />

              {averageValue !== null && (
                <ReferenceLine
                  yAxisId="left"
                  y={averageValue}
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                />
              )}

              {availableLines.map((line) => {
                if (hiddenKeys[line.key]) return null
                return (
                  <Line
                    key={line.key}
                    yAxisId={line.yAxisId || 'left'}
                    type="monotone"
                    name={line.label}
                    dataKey={line.key}
                    stroke={line.color}
                    strokeWidth={line.isYoYSeries ? 2 : 2.8}
                    strokeDasharray={line.strokeDasharray}
                    dot={{ r: 3.5, strokeWidth: 2, fill: '#ffffff' }}
                    activeDot={{ r: 6, strokeWidth: 2 }}
                  />
                )
              })}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}

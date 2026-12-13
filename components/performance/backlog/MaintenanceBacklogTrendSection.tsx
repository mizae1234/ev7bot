'use client'

import React, { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  buildAiSlideMarkdownBrief,
  exportMaintenanceBacklogAiWorkbook,
} from '@/lib/performance/export-maintenance-backlog'
import type { MaintenanceBacklogReportResponse } from '@/lib/performance/maintenance-backlog-types'
import type { CompanyFilter } from '@/lib/performance/types'
import { BacklogChartsGrid } from './BacklogChartsGrid'
import { BacklogDetailModal } from './BacklogDetailModal'
import { BacklogExecutiveMatrix } from './BacklogExecutiveMatrix'

interface MaintenanceBacklogTrendSectionProps {
  company: CompanyFilter
  project: string
  model: string
}

const fetcher = async (url: string): Promise<MaintenanceBacklogReportResponse> => {
  const res = await fetch(url)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `HTTP ${res.status}`)
  }
  return res.json()
}

export function MaintenanceBacklogTrendSection({
  company,
  project,
  model,
}: MaintenanceBacklogTrendSectionProps) {
  const [months, setMonths] = useState<6 | 12>(6)
  const [includeCurrent, setIncludeCurrent] = useState<boolean>(false)
  const [exporting, setExporting] = useState<boolean>(false)
  const [copiedAiBrief, setCopiedAiBrief] = useState<boolean>(false)

  // Cached full detail payload when user exports or drills down
  const [detailCache, setDetailCache] = useState<{
    cacheKey: string
    report: MaintenanceBacklogReportResponse
  } | null>(null)
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false)

  const [drilldownState, setDrilldownState] = useState<{
    open: boolean
    monthKey: string
    mode: 'backlog' | 'completed'
  }>({
    open: false,
    monthKey: '',
    mode: 'backlog',
  })

  const baseParamsStr = useMemo(() => {
    const qs = new URLSearchParams({
      months: String(months),
      includeCurrent: includeCurrent ? '1' : '0',
      company,
      project,
      model,
    })
    return qs.toString()
  }, [months, includeCurrent, company, project, model])

  const summaryUrl = `/api/performance/maintenance-backlog?${baseParamsStr}&includeDetails=0`

  const { data, error, isLoading } = useSWR<MaintenanceBacklogReportResponse>(
    summaryUrl,
    fetcher,
    {
      revalidateOnFocus: false,
      keepPreviousData: true,
    }
  )

  const ensureFullDetailsLoaded = useCallback(async (): Promise<MaintenanceBacklogReportResponse | null> => {
    if (detailCache && detailCache.cacheKey === baseParamsStr) {
      return detailCache.report
    }
    setLoadingDetails(true)
    try {
      const res = await fetch(
        `/api/performance/maintenance-backlog?${baseParamsStr}&includeDetails=1`
      )
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}))
        throw new Error(errBody.error || `HTTP ${res.status}`)
      }
      const fullReport = (await res.json()) as MaintenanceBacklogReportResponse
      setDetailCache({ cacheKey: baseParamsStr, report: fullReport })
      return fullReport
    } catch (err) {
      console.error('[MaintenanceBacklogTrendSection] Failed loading raw details:', err)
      return data ?? null
    } finally {
      setLoadingDetails(false)
    }
  }, [baseParamsStr, detailCache, data])

  const handleExportAiWorkbook = async () => {
    setExporting(true)
    try {
      const fullReport = await ensureFullDetailsLoaded()
      if (fullReport) {
        exportMaintenanceBacklogAiWorkbook(fullReport)
      }
    } finally {
      setExporting(false)
    }
  }

  const handleCopyAiBrief = async () => {
    if (!data) return
    try {
      const brief = buildAiSlideMarkdownBrief(data)
      await navigator.clipboard.writeText(brief)
      setCopiedAiBrief(true)
      setTimeout(() => setCopiedAiBrief(false), 2600)
    } catch (err) {
      console.error('Clipboard copy failed:', err)
    }
  }

  const handleOpenDrilldown = async (monthKey: string, mode: 'backlog' | 'completed') => {
    setDrilldownState({ open: true, monthKey, mode })
    await ensureFullDetailsLoaded()
  }

  const latestSnap = data?.snapshots[data.snapshots.length - 1]
  const firstSnap = data?.snapshots[0]
  const backlogNetChange =
    latestSnap && firstSnap ? latestSnap.totalBacklogCars - firstSnap.totalBacklogCars : 0

  const fast14Pct =
    latestSnap && latestSnap.completedTotalCars > 0
      ? Math.round(
          ((latestSnap.completedWithin7Days + latestSnap.completed8To14Days) /
            latestSnap.completedTotalCars) *
            1000
        ) / 10
      : 0

  return (
    <section className="space-y-5">
      {/* Section Header Card */}
      <div className="rounded-3xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/70 p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-100/90 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold mb-1.5">
              <span>📊 Executive Backlog & SLA Turnaround Snapshot</span>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">
              เทรนด์งานค้างซ่อม ณ สิ้นเดือน ({months} เดือนย้อนหลัง) & ความเร็วซ่อมเสร็จ 7 / 14 / 30 วัน
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              ตัดยอดย้อนหลัง ณ วันสิ้นเดือน แยกรถมีสัญญา • มีรถทดแทน • รถไม่มีเจ้าของ • บริษัทประกัน & ชั้นประกัน (ชั้น 1 / ชั้น 3) พร้อม Export Raw Detail สำหรับโยนให้ AI ทำสไลด์ผู้บริหาร
            </p>
          </div>

          {/* Controls & AI Export Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-white p-0.5 border border-slate-200 shadow-2xs">
              <button
                type="button"
                onClick={() => setMonths(6)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  months === 6
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ย้อนหลัง 6 เดือน
              </button>
              <button
                type="button"
                onClick={() => setMonths(12)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  months === 12
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ย้อนหลัง 12 เดือน
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer select-none shadow-2xs">
              <input
                type="checkbox"
                checked={includeCurrent}
                onChange={(e) => setIncludeCurrent(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>+ เดือนปัจจุบัน (ณ วันนี้)</span>
            </label>

            <button
              type="button"
              onClick={handleCopyAiBrief}
              disabled={!data}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold transition cursor-pointer shadow-2xs disabled:opacity-50"
            >
              {copiedAiBrief ? '✅ คัดลอกตารางสรุปแล้ว!' : '🤖 คัดลอกสรุปให้ AI'}
            </button>

            <button
              type="button"
              onClick={handleExportAiWorkbook}
              disabled={!data || exporting}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition cursor-pointer shadow-sm disabled:opacity-50"
            >
              {exporting
                ? '⏳ กำลังเตรียม Raw Detail...'
                : '📥 Export Excel + Raw Detail (ทำ Slide AI)'}
            </button>
          </div>
        </div>

        {/* Executive Quick Highlights Strip */}
        {latestSnap && (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mt-5 pt-4 border-t border-indigo-100/80">
            <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3">
              <div className="text-[11px] font-bold text-slate-500">
                ค้างซ่อม ({latestSnap.shortLabel})
              </div>
              <div className="text-lg font-black text-slate-900 mt-0.5">
                {latestSnap.totalBacklogCars.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน</span>
              </div>
              <div
                className={`text-[10.5px] font-bold mt-0.5 ${
                  backlogNetChange > 0
                    ? 'text-rose-600'
                    : backlogNetChange < 0
                      ? 'text-emerald-600'
                      : 'text-slate-400'
                }`}
              >
                {backlogNetChange > 0 ? `+${backlogNetChange}` : backlogNetChange} คัน เทียบต้นงวด
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 border border-violet-200/80 p-3">
              <div className="text-[11px] font-bold text-violet-700">มีรถทดแทน (ณ สิ้นเดือน)</div>
              <div className="text-lg font-black text-violet-900 mt-0.5">
                {latestSnap.withReplacement.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน</span>
              </div>
              <div className="text-[10.5px] text-slate-500 mt-0.5">
                จากรถมีสัญญารวม {latestSnap.withContractTotal.toLocaleString()} คัน
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 border border-sky-200/80 p-3">
              <div className="text-[11px] font-bold text-sky-700">มีสัญญา (ไม่ใช้รถทดแทน)</div>
              <div className="text-lg font-black text-sky-900 mt-0.5">
                {latestSnap.contractWithoutReplacement.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน</span>
              </div>
              <div className="text-[10.5px] text-slate-500 mt-0.5">
                มีผู้เช่าถือสัญญา ณ สิ้นเดือน
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 border border-amber-200/80 p-3">
              <div className="text-[11px] font-bold text-amber-700">ไม่มีเจ้าของ (รถว่าง)</div>
              <div className="text-lg font-black text-amber-900 mt-0.5">
                {latestSnap.noOwner.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน</span>
              </div>
              <div className="text-[10.5px] text-slate-500 mt-0.5">
                รถใหม่ / รถรับคืนซ่อมปรับสภาพ
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 border border-emerald-200/80 p-3">
              <div className="text-[11px] font-bold text-emerald-700">
                ซ่อมเสร็จไว ≤ 14 วัน ({latestSnap.shortLabel})
              </div>
              <div className="text-lg font-black text-emerald-900 mt-0.5">
                {(
                  latestSnap.completedWithin7Days + latestSnap.completed8To14Days
                ).toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน ({fast14Pct}%)</span>
              </div>
              <div className="text-[10.5px] text-slate-500 mt-0.5">
                ≤7 วัน: {latestSnap.completedWithin7Days} • 8–14 วัน: {latestSnap.completed8To14Days}
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 border border-rose-200/80 p-3">
              <div className="text-[11px] font-bold text-rose-700">
                ซ่อมเสร็จนาน &gt; 30 วัน ({latestSnap.shortLabel})
              </div>
              <div className="text-lg font-black text-rose-900 mt-0.5">
                {latestSnap.completedOver30Days.toLocaleString()}{' '}
                <span className="text-xs font-semibold text-slate-500">คัน</span>
              </div>
              <div className="text-[10.5px] text-slate-500 mt-0.5">
                15–30 วัน: {latestSnap.completed15To30Days} • เฉลี่ย {latestSnap.avgCompletedRepairDays} วัน
              </div>
            </div>
          </div>
        )}
      </div>

      {error && !data && (
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-5 text-center text-xs text-rose-700 font-semibold">
          ⚠️ ไม่สามารถโหลดเทรนด์งานค้างซ่อมย้อนหลังได้: {error.message}
        </div>
      )}

      {isLoading && !data && (
        <div className="h-64 rounded-3xl bg-white/80 border border-slate-200 animate-pulse" />
      )}

      {data && (
        <>
          <BacklogChartsGrid
            snapshots={data.snapshots}
            insuranceTierOptions={data.insuranceTierOptions}
            insuranceCompanyOptions={data.insuranceCompanyOptions}
            onSelectMonthDrilldown={handleOpenDrilldown}
          />

          <BacklogExecutiveMatrix
            snapshots={data.snapshots}
            insuranceTierOptions={data.insuranceTierOptions}
            insuranceCompanyOptions={data.insuranceCompanyOptions}
            onSelectMonthDrilldown={handleOpenDrilldown}
          />
        </>
      )}

      <BacklogDetailModal
        isOpen={drilldownState.open}
        isLoading={loadingDetails}
        selectedMonthKey={drilldownState.monthKey}
        initialTab={drilldownState.mode}
        snapshots={data?.snapshots ?? []}
        backlogDetails={detailCache?.report.backlogDetails ?? []}
        completedDetails={detailCache?.report.completedDetails ?? []}
        onChangeMonth={(mk) => setDrilldownState((prev) => ({ ...prev, monthKey: mk }))}
        onExportWorkbook={handleExportAiWorkbook}
        onClose={() => setDrilldownState((prev) => ({ ...prev, open: false }))}
      />
    </section>
  )
}

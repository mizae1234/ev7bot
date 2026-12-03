'use client'

import React from 'react'
import { ExportButton } from '@/lib/exportExcel'
import { PERFORMANCE_DOMAIN_TABS } from '@/lib/performance/chart-configs'
import type {
  CompanyFilter,
  PerformanceDomainId,
  PerformanceFilterOptions,
  PerformanceQueryFilters,
  PeriodGranularity,
} from '@/lib/performance/types'

const WEEK_WINDOW_OPTIONS = [
  { value: 8, label: '8 สัปดาห์ล่าสุด' },
  { value: 12, label: '12 สัปดาห์ล่าสุด' },
  { value: 24, label: '24 สัปดาห์ (ครึ่งปี)' },
  { value: 52, label: '52 สัปดาห์ (1 ปี)' },
]

interface PerformanceFilterBarProps {
  filters: PerformanceQueryFilters
  filterOptions: PerformanceFilterOptions
  activeDomain: PerformanceDomainId
  showYoY: boolean
  isRefreshing: boolean
  periodSummaryLabel: string
  onChangeGranularity: (granularity: PeriodGranularity) => void
  onChangeYear: (year: number) => void
  onChangeWeeks: (weeks: number) => void
  onChangeCompany: (company: CompanyFilter) => void
  onChangeProject: (project: string) => void
  onChangeModel: (model: string) => void
  onChangeDomain: (domain: PerformanceDomainId) => void
  onToggleYoY: () => void
  onResetFilters: () => void
  onRefresh: () => void
  onExportExcel: () => void
  onOpenRawModal: () => void
}

export function PerformanceFilterBar({
  filters,
  filterOptions,
  activeDomain,
  showYoY,
  isRefreshing,
  periodSummaryLabel,
  onChangeGranularity,
  onChangeYear,
  onChangeWeeks,
  onChangeCompany,
  onChangeProject,
  onChangeModel,
  onChangeDomain,
  onToggleYoY,
  onResetFilters,
  onRefresh,
  onExportExcel,
  onOpenRawModal,
}: PerformanceFilterBarProps) {
  const hasCustomDimensionFilters =
    filters.company !== 'ALL' || filters.project !== 'ALL' || filters.model !== 'ALL'

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-emerald-200/80 bg-white/90 backdrop-blur-md p-4 sm:p-5 shadow-sm space-y-4">
        {/* Top Row: Title + Granularity Switch + Export / Raw Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-[11px] font-bold">
              <span>📊 Executive Performance Analytics</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              วิเคราะห์ผลการดำเนินงาน (ส่งมอบ • รับคืน • งานซ่อม • กรมธรรม์/ภาษี)
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {periodSummaryLabel} • เปรียบเทียบแนวโน้มรายงวดและดึง Raw Data ไปต่อยอด Dashboard ได้ทันที
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Period Granularity Segmented Control */}
            <div className="inline-flex rounded-2xl bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => onChangeGranularity('monthly')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  filters.granularity === 'monthly'
                    ? 'bg-white text-emerald-800 shadow-xs border border-emerald-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📅 รายเดือน
              </button>
              <button
                type="button"
                onClick={() => onChangeGranularity('weekly')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  filters.granularity === 'weekly'
                    ? 'bg-white text-emerald-800 shadow-xs border border-emerald-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📆 รายสัปดาห์
              </button>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              <span className={isRefreshing ? 'animate-spin inline-block' : ''}>🔄</span>
              <span>รีเฟรช</span>
            </button>

            <button
              type="button"
              onClick={onOpenRawModal}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 hover:text-white bg-indigo-500/10 hover:bg-indigo-600 px-3 py-1.5 rounded-xl transition-all duration-200 border border-indigo-500/20 hover:border-indigo-600 shadow-xs cursor-pointer"
            >
              🗂️ ดึง Raw Data (ทำ Dashboard เอง)
            </button>

            <ExportButton onClick={onExportExcel} label="📥 Export ตารางสรุป" />
          </div>
        </div>

        {/* Second Row: Period & Dimension Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-3 border-t border-slate-100">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              ปีที่วิเคราะห์
            </label>
            <select
              value={filters.year}
              onChange={(e) => onChangeYear(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            >
              {filterOptions.years.map((yr) => (
                <option key={yr} value={yr}>
                  พ.ศ. {yr + 543} ({yr})
                </option>
              ))}
            </select>
          </div>

          {filters.granularity === 'monthly' ? (
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                เทียบข้ามปี (YoY)
              </label>
              <button
                type="button"
                onClick={onToggleYoY}
                className={`w-full rounded-xl border px-3 py-2 text-xs font-semibold transition flex items-center justify-between cursor-pointer ${
                  showYoY
                    ? 'border-indigo-300 bg-indigo-50/80 text-indigo-800'
                    : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>เส้นเทียบปี {filters.year + 542}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    showYoY ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {showYoY ? 'เปิด' : 'ปิด'}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                จำนวนสัปดาห์
              </label>
              <select
                value={filters.weeks}
                onChange={(e) => onChangeWeeks(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
              >
                {WEEK_WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              สังกัดบริษัท
            </label>
            <select
              value={filters.company}
              onChange={(e) => onChangeCompany(e.target.value as CompanyFilter)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            >
              {filterOptions.companies.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              โปรเจกต์
            </label>
            <select
              value={filters.project}
              onChange={(e) => onChangeProject(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            >
              {filterOptions.projects.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                รุ่นรถยนต์
              </label>
              {hasCustomDimensionFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  ล้างตัวกรอง
                </button>
              )}
            </div>
            <select
              value={filters.model}
              onChange={(e) => onChangeModel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            >
              {filterOptions.models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Focused 4-Domain Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {PERFORMANCE_DOMAIN_TABS.map((tab) => {
          const isActive = activeDomain === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeDomain(tab.id)}
              title={tab.description}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold transition-all border cursor-pointer ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-600/20'
                  : 'bg-white/90 text-slate-600 border-slate-200/90 hover:bg-emerald-50/60 hover:text-emerald-800 hover:border-emerald-200'
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

'use client'

import React, { useMemo, useState } from 'react'
import useSWR from 'swr'
import { AuthGuard } from '@/components/ui/AuthGuard'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { ComplianceForecastSection } from '@/components/performance/ComplianceForecastSection'
import { ExecutiveScorecardGrid } from '@/components/performance/ExecutiveScorecardGrid'
import { MaintenanceBacklogTrendSection } from '@/components/performance/backlog/MaintenanceBacklogTrendSection'
import { MultiLineTrendChart } from '@/components/performance/MultiLineTrendChart'
import { OperationalInsightsGrid } from '@/components/performance/OperationalInsightsGrid'
import { PeriodComparisonMatrix } from '@/components/performance/PeriodComparisonMatrix'
import { PerformanceFilterBar } from '@/components/performance/PerformanceFilterBar'
import { PortfolioHealthBanner } from '@/components/performance/PortfolioHealthBanner'
import { RawDataExportModal } from '@/components/performance/RawDataExportModal'
import { PERFORMANCE_CHART_SECTIONS } from '@/lib/performance/chart-configs'
import { getBangkokTodayParts } from '@/lib/performance/date-buckets'
import { exportPerformanceWorkbook } from '@/lib/performance/export-performance'
import type {
  CompanyFilter,
  PerformanceDomainId,
  PerformanceQueryFilters,
  PerformanceReportResponse,
  PeriodGranularity,
} from '@/lib/performance/types'

const fetcher = async (url: string): Promise<PerformanceReportResponse> => {
  const res = await fetch(url)
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}))
    throw new Error(errBody.error || `HTTP ${res.status}`)
  }
  return res.json()
}

function PerformanceAnalyticsContent() {
  const initialYear = useMemo(() => getBangkokTodayParts().year, [])

  const [granularity, setGranularity] = useState<PeriodGranularity>('monthly')
  const [year, setYear] = useState<number>(initialYear)
  const [weeks, setWeeks] = useState<number>(12)
  const [company, setCompany] = useState<CompanyFilter>('ALL')
  const [project, setProject] = useState<string>('ALL')
  const [model, setModel] = useState<string>('ALL')
  const [activeDomain, setActiveDomain] = useState<PerformanceDomainId>('all')
  const [showYoY, setShowYoY] = useState<boolean>(true)
  const [rawModalOpen, setRawModalOpen] = useState<boolean>(false)

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams({
      granularity,
      year: String(year),
      weeks: String(weeks),
      company,
      project,
      model,
    })
    return `/api/performance?${params.toString()}`
  }, [granularity, year, weeks, company, project, model])

  const { data, error, isLoading, isValidating, mutate } = useSWR<PerformanceReportResponse>(
    queryUrl,
    fetcher,
    {
      revalidateOnFocus: false,
      keepPreviousData: true,
    }
  )

  const currentFilters: PerformanceQueryFilters = {
    granularity,
    year,
    weeks,
    company,
    project,
    model,
  }

  const visibleCharts = useMemo(() => {
    if (activeDomain === 'all') return PERFORMANCE_CHART_SECTIONS
    return PERFORMANCE_CHART_SECTIONS.filter((cfg) => cfg.domain === activeDomain)
  }, [activeDomain])

  const showComplianceSection = activeDomain === 'all' || activeDomain === 'compliance'
  const showMaintenanceBacklogSection = activeDomain === 'all' || activeDomain === 'maintenance'
  const showOperationalInsights =
    activeDomain === 'all' || activeDomain === 'maintenance' || activeDomain === 'retention'

  const defaultStartDate = data?.series[0]?.startDate || `${year}-01-01`
  const defaultEndDate =
    data?.series[data.series.length - 1]?.endDate || `${year}-12-31`

  const handleResetFilters = () => {
    setCompany('ALL')
    setProject('ALL')
    setModel('ALL')
  }

  const handleExportSummary = () => {
    if (!data) return
    exportPerformanceWorkbook(data)
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-emerald-50/20 to-sky-50/30 pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <PerformanceFilterBar
          filters={currentFilters}
          filterOptions={
            data?.filterOptions ?? {
              years: [initialYear, initialYear - 1],
              companies: [
                { value: 'ALL', label: 'ทุกบริษัท (EV7 + GI)' },
                { value: 'EV7', label: 'EV7' },
                { value: 'GI', label: 'GI' },
              ],
              projects: [{ value: 'ALL', label: 'ทุกโปรเจกต์' }],
              models: [{ value: 'ALL', label: 'ทุกรุ่นรถยนต์' }],
            }
          }
          activeDomain={activeDomain}
          showYoY={showYoY}
          isRefreshing={isValidating}
          periodSummaryLabel={data?.periodSummaryLabel ?? 'กำลังโหลดข้อมูลช่วงเวลา...'}
          onChangeGranularity={setGranularity}
          onChangeYear={setYear}
          onChangeWeeks={setWeeks}
          onChangeCompany={setCompany}
          onChangeProject={setProject}
          onChangeModel={setModel}
          onChangeDomain={setActiveDomain}
          onToggleYoY={() => setShowYoY((prev) => !prev)}
          onResetFilters={handleResetFilters}
          onRefresh={() => mutate()}
          onExportExcel={handleExportSummary}
          onOpenRawModal={() => setRawModalOpen(true)}
        />

        {error && !data && (
          <div className="rounded-3xl border border-rose-200 bg-rose-50/80 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-rose-800">
              ⚠️ ไม่สามารถโหลดข้อมูลวิเคราะห์ผลการดำเนินงานได้
            </p>
            <p className="text-xs text-rose-600">{error.message}</p>
            <button
              type="button"
              onClick={() => mutate()}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
            >
              ลองใหม่อีกครั้ง
            </button>
          </div>
        )}

        {isLoading && !data && (
          <div className="space-y-5">
            <LoadingSkeleton />
            <LoadingSkeleton />
          </div>
        )}

        {data && (
          <div className={`space-y-6 transition-opacity duration-200 ${isValidating ? 'opacity-80' : 'opacity-100'}`}>
            {data.mockMode && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-800 flex items-center gap-2">
                <span>🧪</span>
                <span>
                  กำลังแสดงข้อมูลจำลอง (Mock Mode) เนื่องจากยังไม่ได้เชื่อมต่อฐานข้อมูลหลักในสภาพแวดล้อมนี้
                </span>
              </div>
            )}

            {/* 1. Live Fleet Utilization Banner */}
            <PortfolioHealthBanner snapshot={data.portfolioSnapshot} />

            {/* 2. Executive KPI Cards */}
            <ExecutiveScorecardGrid
              kpis={data.kpis}
              series={data.series}
              granularity={granularity}
            />

            {/* 3. Multi-Line Trend Charts Grid (4 Focused Core Domains) */}
            {visibleCharts.length > 0 && (
              <div
                className={`grid grid-cols-1 ${
                  visibleCharts.length > 1 ? 'xl:grid-cols-2' : 'xl:grid-cols-1'
                } gap-5`}
              >
                {visibleCharts.map((chartCfg) => (
                  <MultiLineTrendChart
                    key={chartCfg.id}
                    config={chartCfg}
                    data={data.series}
                    granularity={granularity}
                    showYoY={showYoY}
                  />
                ))}
              </div>
            )}

            {/* 4. Historical 6-Month EOM Maintenance Backlog, Insurance & SLA 7/14/30 Trend */}
            {showMaintenanceBacklogSection && (
              <MaintenanceBacklogTrendSection
                company={company}
                project={project}
                model={model}
              />
            )}

            {/* 5. Compliance Health & 12-Month Forward Expiry Forecast */}
            {showComplianceSection && (
              <ComplianceForecastSection
                pillars={data.compliancePillars}
                forecastSeries={data.expiryForecastSeries}
              />
            )}

            {/* 5. Garage SLA Benchmarking & Problem/Return Breakdowns */}
            {showOperationalInsights && (
              <OperationalInsightsGrid
                garageScorecard={data.garageScorecard}
                problemBreakdown={data.problemBreakdown}
                returnReasonBreakdown={data.returnReasonBreakdown}
              />
            )}

            {/* 6. Focused 4-Group Period Comparison Matrix */}
            <PeriodComparisonMatrix series={data.series} granularity={granularity} />
          </div>
        )}
      </div>

      {/* Self-Service BI Raw Data Modal */}
      <RawDataExportModal
        isOpen={rawModalOpen}
        defaultStartDate={defaultStartDate}
        defaultEndDate={defaultEndDate}
        company={company}
        project={project}
        model={model}
        onClose={() => setRawModalOpen(false)}
      />
    </main>
  )
}

export default function PerformancePage() {
  return (
    <AuthGuard>
      <PerformanceAnalyticsContent />
    </AuthGuard>
  )
}

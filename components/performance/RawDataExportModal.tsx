'use client'

import React, { useEffect, useState } from 'react'
import { RAW_DATASET_DEFINITIONS } from '@/lib/performance/chart-configs'
import { exportRawFlatCsv, exportRawFlatWorkbook } from '@/lib/performance/export-performance'
import type {
  CompanyFilter,
  RawDataExportResponse,
  RawDatasetKey,
} from '@/lib/performance/types'

interface RawDataExportModalProps {
  isOpen: boolean
  defaultStartDate: string
  defaultEndDate: string
  company: CompanyFilter
  project: string
  model: string
  onClose: () => void
}

export function RawDataExportModal({
  isOpen,
  defaultStartDate,
  defaultEndDate,
  company,
  project,
  model,
  onClose,
}: RawDataExportModalProps) {
  const [startDate, setStartDate] = useState(defaultStartDate)
  const [endDate, setEndDate] = useState(defaultEndDate)
  const [selectedDatasets, setSelectedDatasets] = useState<Record<RawDatasetKey, boolean>>({
    deliveries: true,
    returns_repossess: true,
    maintenance: true,
    maintenance_eom_backlog: true,
    replacements_all: true,
    policies_tax: true,
    delivery_plan: true,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewData, setPreviewData] = useState<RawDataExportResponse | null>(null)
  const [activePreviewTab, setActivePreviewTab] = useState<RawDatasetKey>('deliveries')

  useEffect(() => {
    if (isOpen) {
      setStartDate(defaultStartDate)
      setEndDate(defaultEndDate)
      setPreviewData(null)
      setError(null)
    }
  }, [isOpen, defaultStartDate, defaultEndDate])

  if (!isOpen) return null

  const activeKeys = RAW_DATASET_DEFINITIONS.map((d) => d.key).filter(
    (k) => selectedDatasets[k]
  )

  const toggleDataset = (key: RawDatasetKey) => {
    setSelectedDatasets((prev) => ({
      ...prev,
      [key]: !prev[key],
    }))
  }

  const fetchRawPayload = async (): Promise<RawDataExportResponse | null> => {
    if (activeKeys.length === 0) {
      setError('กรุณาเลือกชุดข้อมูลอย่างน้อย 1 รายการ')
      return null
    }
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({
        datasets: activeKeys.join(','),
        startDate,
        endDate,
        company,
        project,
        model,
      })
      const res = await fetch(`/api/performance/raw?${qs.toString()}`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `HTTP ${res.status}`)
      }
      const payload = (await res.json()) as RawDataExportResponse
      setPreviewData(payload)
      if (payload.tables.length > 0) {
        setActivePreviewTab(payload.tables[0].dataset)
      }
      return payload
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลดิบได้'
      setError(msg)
      return null
    } finally {
      setLoading(false)
    }
  }

  const handleDownloadAllExcel = async () => {
    const payload =
      previewData &&
      previewData.startDate === startDate &&
      previewData.endDate === endDate &&
      previewData.tables.length === activeKeys.length
        ? previewData
        : await fetchRawPayload()

    if (payload) {
      exportRawFlatWorkbook(payload)
    }
  }

  const activeTable = previewData?.tables.find((t) => t.dataset === activePreviewTab) || null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-6">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4 bg-gradient-to-r from-emerald-50/70 via-white to-sky-50/70">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10.5px] font-bold mb-1">
              <span>🗂️ Self-Service BI & PivotTable Ready</span>
            </div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">
              ดึงข้อมูลดิบ (Raw Data) สำหรับสร้าง Dashboard เอง
            </h2>
            <p className="text-xs text-slate-500">
              ส่งออกข้อมูลระดับรายรายการแบบ Flat Table (แถวที่ 1 เป็นหัวคอลัมน์มาตรฐาน พร้อมคอลัมน์ Month_Key และ Week_Monday) นำเข้า Excel PivotTable, Power BI หรือ Looker Studio ได้ทันที
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-sm transition cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Step 1: Date Range & Active Filter Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                ตั้งแต่วันที่ (Start Date)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                ถึงวันที่ (End Date)
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="flex flex-col justify-center text-xs text-slate-600 bg-white rounded-xl border border-slate-200/70 px-3 py-2">
              <span className="text-[10.5px] font-bold text-slate-400 uppercase">
                ตัวกรองที่เชื่อมจากหน้าหลัก
              </span>
              <span className="font-semibold text-slate-800 truncate mt-0.5">
                บริษัท: {company} • โปรเจกต์: {project} • รุ่น: {model}
              </span>
            </div>
          </div>

          {/* Step 2: Select Raw Datasets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                เลือกตารางข้อมูลดิบที่ต้องการส่งออก ({activeKeys.length}/{RAW_DATASET_DEFINITIONS.length})
              </p>
              <button
                type="button"
                onClick={() => {
                  const allSelected = activeKeys.length === RAW_DATASET_DEFINITIONS.length
                  const nextState = {} as Record<RawDatasetKey, boolean>
                  for (const d of RAW_DATASET_DEFINITIONS) {
                    nextState[d.key] = !allSelected
                  }
                  setSelectedDatasets(nextState)
                }}
                className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                {activeKeys.length === RAW_DATASET_DEFINITIONS.length ? 'ยกเลิกทั้งหมด' : 'เลือกทั้งหมด'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {RAW_DATASET_DEFINITIONS.map((def) => {
                const checked = !!selectedDatasets[def.key]
                return (
                  <label
                    key={def.key}
                    className={`flex items-start gap-3 p-3 rounded-2xl border transition cursor-pointer ${
                      checked
                        ? 'border-emerald-300 bg-emerald-50/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDataset(def.key)}
                      className="mt-1 accent-emerald-600 w-4 h-4 rounded cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{def.icon}</span>
                        <span className="text-xs font-bold text-slate-900">{def.label}</span>
                        {def.isSnapshot && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[9.5px] font-bold">
                            ทั้งพอร์ตปัจจุบัน
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{def.description}</p>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
              ⚠️ {error}
            </div>
          )}

          {/* Optional Live Preview Table */}
          {previewData && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {previewData.tables.map((tbl) => (
                    <button
                      key={tbl.dataset}
                      type="button"
                      onClick={() => setActivePreviewTab(tbl.dataset)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        activePreviewTab === tbl.dataset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {tbl.sheetName} ({tbl.totalRows.toLocaleString()} แถว)
                    </button>
                  ))}
                </div>

                {activeTable && (
                  <button
                    type="button"
                    onClick={() => exportRawFlatCsv(activeTable, startDate, endDate)}
                    className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-600 text-sky-700 hover:text-white border border-sky-200 text-xs font-bold transition cursor-pointer"
                  >
                    📄 ดาวน์โหลดเฉพาะชีตนี้ (.CSV)
                  </button>
                )}
              </div>

              {activeTable && (
                <div className="rounded-2xl border border-slate-200 overflow-x-auto max-h-60">
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="bg-slate-100 sticky top-0">
                      <tr>
                        {activeTable.columns.map((col) => (
                          <th
                            key={col}
                            className="py-2 px-2.5 text-left font-bold text-slate-700 border-b border-slate-200 whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeTable.rows.slice(0, 10).map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap max-w-[220px] truncate"
                            >
                              {cell ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {activeTable.rows.length === 0 && (
                        <tr>
                          <td
                            colSpan={activeTable.columns.length}
                            className="py-6 text-center text-slate-400"
                          >
                            ไม่พบรายการในช่วงวันที่เลือก
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {activeTable && activeTable.totalRows > 10 && (
                <p className="text-[11px] text-slate-400">
                  * แสดงตัวอย่าง 10 แถวแรกจากทั้งหมด {activeTable.totalRows.toLocaleString()} แถว (ไฟล์ที่ดาวน์โหลดจะได้ข้อมูลครบทุกแถว)
                </p>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={fetchRawPayload}
            disabled={loading || activeKeys.length === 0}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            {loading ? '⏳ กำลังดึงข้อมูล...' : '🔍 ดูตัวอย่าง & นับจำนวนแถว'}
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-200/80 hover:bg-slate-300/80 text-slate-700 text-xs font-bold transition cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              onClick={handleDownloadAllExcel}
              disabled={loading || activeKeys.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {loading
                ? '⏳ กำลังสร้างไฟล์...'
                : '📦 ดาวน์โหลด Raw Data (.xlsx Flat Table)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

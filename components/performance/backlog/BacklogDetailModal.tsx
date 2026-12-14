'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import type {
  BacklogMonthSnapshot,
  BacklogRawVehicleDetailRow,
  CompletedSlaRawDetailRow,
} from '@/lib/performance/maintenance-backlog-types'

interface BacklogDetailModalProps {
  isOpen: boolean
  isLoading: boolean
  selectedMonthKey: string
  initialTab: 'backlog' | 'completed'
  snapshots: BacklogMonthSnapshot[]
  backlogDetails: BacklogRawVehicleDetailRow[]
  completedDetails: CompletedSlaRawDetailRow[]
  onChangeMonth: (monthKey: string) => void
  onExportWorkbook: () => void
  onClose: () => void
}

export function BacklogDetailModal({
  isOpen,
  isLoading,
  selectedMonthKey,
  initialTab,
  snapshots,
  backlogDetails,
  completedDetails,
  onChangeMonth,
  onExportWorkbook,
  onClose,
}: BacklogDetailModalProps) {
  const [tab, setTab] = useState<'backlog' | 'completed'>(initialTab)
  const [search, setSearch] = useState('')
  const [segmentFilter, setSegmentFilter] = useState<string>('ALL')

  React.useEffect(() => {
    setTab(initialTab)
    setSegmentFilter('ALL')
  }, [initialTab, selectedMonthKey])

  const filteredBacklog = useMemo(() => {
    const q = search.trim().toLowerCase()
    return backlogDetails.filter((r) => {
      if (r.snapshotMonth !== selectedMonthKey) return false
      if (segmentFilter !== 'ALL') {
        if (
          segmentFilter === 'CONTRACT_WITH_REPLACEMENT' ||
          segmentFilter === 'CONTRACT_NO_REPLACEMENT' ||
          segmentFilter === 'NO_OWNER'
        ) {
          if (r.ownershipCode !== segmentFilter) return false
        } else if (segmentFilter === 'OVER_30') {
          if (r.daysPendingAtCutoff <= 30) return false
        }
      }
      if (!q) return true
      return (
        r.registerNo.toLowerCase().includes(q) ||
        r.vinNo.toLowerCase().includes(q) ||
        r.model.toLowerCase().includes(q) ||
        r.insuranceCompany.toLowerCase().includes(q) ||
        r.insuranceTier.toLowerCase().includes(q) ||
        r.garageLocation.toLowerCase().includes(q) ||
        r.replacementRegNo.toLowerCase().includes(q)
      )
    })
  }, [backlogDetails, selectedMonthKey, segmentFilter, search])

  const filteredCompleted = useMemo(() => {
    const q = search.trim().toLowerCase()
    return completedDetails.filter((c) => {
      if (c.completedMonth !== selectedMonthKey) return false
      if (segmentFilter !== 'ALL' && c.slaBucketCode !== segmentFilter) return false
      if (!q) return true
      return (
        c.registerNo.toLowerCase().includes(q) ||
        c.vinNo.toLowerCase().includes(q) ||
        c.model.toLowerCase().includes(q) ||
        c.insuranceCompany.toLowerCase().includes(q) ||
        c.insuranceTier.toLowerCase().includes(q) ||
        c.garageLocation.toLowerCase().includes(q)
      )
    })
  }, [completedDetails, selectedMonthKey, segmentFilter, search])

  if (!isOpen) return null

  const activeSnap = snapshots.find((s) => s.monthKey === selectedMonthKey)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-gradient-to-r from-indigo-50/70 via-white to-emerald-50/70 flex-wrap">
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900">
              🔍 เจาะลึกรายชื่อรถรายคัน — {activeSnap?.fullLabel || selectedMonthKey}
            </h3>
            <p className="text-xs text-slate-500">
              ตรวจสอบสถานะสัญญา รถทดแทน บริษัทประกัน ชั้นประกัน อู่ซ่อม และระยะเวลาซ่อมรายคัน
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedMonthKey}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {snapshots.map((s) => (
                <option key={s.monthKey} value={s.monthKey}>
                  {s.fullLabel}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onExportWorkbook}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
            >
              📥 Export Raw Detail (.xlsx)
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-sm cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Filter & Mode Strip */}
        <div className="px-5 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-white p-0.5 border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setTab('backlog')
                  setSegmentFilter('ALL')
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  tab === 'backlog'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รถค้างซ่อม ณ สิ้นเดือน ({activeSnap?.totalBacklogCars ?? 0} คัน)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('completed')
                  setSegmentFilter('ALL')
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  tab === 'completed'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รถซ่อมเสร็จในเดือน ({activeSnap?.completedTotalCars ?? 0} คัน)
              </button>
            </div>

            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              {tab === 'backlog' ? (
                <>
                  <option value="ALL">ทุกกลุ่มสถานะ</option>
                  <option value="CONTRACT_WITH_REPLACEMENT">มีสัญญา (มีรถทดแทน)</option>
                  <option value="CONTRACT_NO_REPLACEMENT">มีสัญญา (ไม่มีรถทดแทน)</option>
                  <option value="NO_OWNER">ไม่มีเจ้าของ (รถว่าง)</option>
                  <option value="OVER_30">ค้างซ่อมสะสมเกิน 30 วัน</option>
                </>
              ) : (
                <>
                  <option value="ALL">ทุกระยะเวลาซ่อม (SLA)</option>
                  <option value="D_0_7">ภายใน 7 วัน (0–7 วัน)</option>
                  <option value="D_8_14">8–14 วัน (ภายใน 14 วัน)</option>
                  <option value="D_15_30">15–30 วัน (ภายใน 30 วัน)</option>
                  <option value="D_GT_30">เกิน 30 วัน (&gt;30 วัน)</option>
                </>
              )}
            </select>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาทะเบียน, VIN, รุ่น, ประกัน, อู่..."
            className="w-full sm:w-64 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800"
          />
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {isLoading ? (
            <div className="py-16 text-center text-xs font-semibold text-slate-500">
              กำลังโหลดข้อมูลรายคัน...
            </div>
          ) : tab === 'backlog' ? (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-600 border-b border-slate-200">
                  <th className="text-left px-3 py-2.5 font-bold">ทะเบียน / รุ่น</th>
                  <th className="text-left px-3 py-2.5 font-bold">สถานะสัญญา & รถทดแทน</th>
                  <th className="text-left px-3 py-2.5 font-bold">บริษัทประกัน / ชั้นประกัน</th>
                  <th className="text-left px-3 py-2.5 font-bold">อู่ซ่อม / ประเภทเคส</th>
                  <th className="text-left px-3 py-2.5 font-bold">วันเข้าซ่อม</th>
                  <th className="text-right px-3 py-2.5 font-bold">ค้าง ณ สิ้นเดือน</th>
                  <th className="text-left px-3 py-2.5 font-bold">อาการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBacklog.slice(0, 300).map((r) => (
                  <tr key={`${r.snapshotMonth}-${r.vinNo}-${r.ticketId ?? 'noticket'}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Link
                        href={`/vehicle/${encodeURIComponent(r.registerNo !== 'ไม่มีทะเบียน' ? r.registerNo : r.vinNo)}`}
                        target="_blank"
                        className="font-extrabold text-indigo-700 hover:underline"
                      >
                        {r.registerNo}
                      </Link>
                      <div className="text-[11px] text-slate-500">
                        {r.model} • {r.project}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {r.inventorySubStatus} • {r.ticketStatusLabel}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                          r.ownershipCode === 'CONTRACT_WITH_REPLACEMENT'
                            ? 'bg-violet-50 text-violet-700 border border-violet-200'
                            : r.ownershipCode === 'CONTRACT_NO_REPLACEMENT'
                              ? 'bg-sky-50 text-sky-700 border border-sky-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {r.ownershipLabel}
                      </span>
                      {r.hasReplacement && (
                        <div className="text-[11px] text-violet-700 font-semibold mt-0.5">
                          รถทดแทน: {r.replacementRegNo}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-800">{r.insuranceCompany}</div>
                      <div className="text-[11px] text-indigo-600 font-semibold">
                        {r.insuranceTier}
                        {r.claimNumber !== '-' ? ` • เคลม ${r.claimNumber}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-800">{r.garageLocation}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.problemType} • {r.damageCase}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                      <div>{r.entryDate}</div>
                      <div className="text-[10.5px] text-slate-400">
                        เสร็จจริง: {r.actualFinishDate}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <span
                        className={`font-black ${
                          r.daysPendingAtCutoff > 30 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {r.daysPendingAtCutoff} วัน
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-[230px] truncate" title={r.issueTitle}>
                      {r.issueTitle}
                    </td>
                  </tr>
                ))}
                {filteredBacklog.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      ไม่พบรายการรถตามตัวกรองที่เลือก
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-600 border-b border-slate-200">
                  <th className="text-left px-3 py-2.5 font-bold">ทะเบียน / รุ่น</th>
                  <th className="text-left px-3 py-2.5 font-bold">สถานะสัญญา & รถทดแทน</th>
                  <th className="text-left px-3 py-2.5 font-bold">บริษัทประกัน / ชั้นประกัน</th>
                  <th className="text-left px-3 py-2.5 font-bold">อู่ซ่อม</th>
                  <th className="text-left px-3 py-2.5 font-bold">เริ่ม – ซ่อมเสร็จ</th>
                  <th className="text-right px-3 py-2.5 font-bold">เวลาซ่อม (SLA)</th>
                  <th className="text-left px-3 py-2.5 font-bold">อาการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCompleted.slice(0, 300).map((c) => (
                  <tr key={`${c.completedMonth}-${c.vinNo}-${c.ticketId}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Link
                        href={`/vehicle/${encodeURIComponent(c.registerNo !== 'ไม่มีทะเบียน' ? c.registerNo : c.vinNo)}`}
                        target="_blank"
                        className="font-extrabold text-emerald-700 hover:underline"
                      >
                        {c.registerNo}
                      </Link>
                      <div className="text-[11px] text-slate-500">
                        {c.model} • {c.project}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-700">{c.ownershipLabel}</div>
                      {c.hadReplacement && (
                        <div className="text-[11px] text-violet-700">
                          รถทดแทน: {c.replacementRegNo}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-800">{c.insuranceCompany}</div>
                      <div className="text-[11px] text-indigo-600 font-semibold">{c.insuranceTier}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-800">{c.garageLocation}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.problemType} • {c.damageCase}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                      {c.startDate} → {c.finishDate}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <span
                        className={`font-black ${
                          c.repairDays > 30
                            ? 'text-rose-600'
                            : c.repairDays <= 7
                              ? 'text-emerald-600'
                              : 'text-slate-900'
                        }`}
                      >
                        {c.repairDays} วัน
                      </span>
                      <div className="text-[10.5px] text-slate-400">{c.slaBucketLabel}</div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-[230px] truncate" title={c.issueTitle}>
                      {c.issueTitle}
                    </td>
                  </tr>
                ))}
                {filteredCompleted.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      ไม่พบรายการซ่อมเสร็จตามตัวกรองที่เลือก
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>
            แสดง{' '}
            {(tab === 'backlog' ? filteredBacklog.length : filteredCompleted.length).toLocaleString()}{' '}
            คัน (ดาวน์โหลด Excel เพื่อรับ Raw Data Detail ครบทุกเดือนไปให้ AI ทำสไลด์)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  )
}

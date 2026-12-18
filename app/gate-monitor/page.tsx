'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { AuthGuard } from '@/components/ui/AuthGuard'
import { Pagination } from '@/components/ui/Pagination'
import { exportToExcel, ExportButton } from '@/lib/exportExcel'

interface GateLog {
  GateLogID: number
  VehicleRef: string | null
  VinNo: string | null
  CheckInTime: string | null
  CheckInCategory: string | null
  CheckInMessage: string | null
  CheckInByName: string | null
  CheckOutTime: string | null
  CheckOutCategory: string | null
  CheckOutMessage: string | null
  CheckOutByName: string | null
  QuantityIn: number
  QuantityOut: number
  Status: string
  Note: string | null
  CreateDate: string
  UpdateDate: string
}

interface GateStats {
  totalToday: number
  totalVehiclesInToday: number
  inYard: number
  inYardNewCars: number
  inYardPlateCars: number
  outPaired: number
  outOnly: number
  cancelled: number
}

interface EditFormState {
  GateLogID: number
  VehicleRef: string
  VinNo: string
  Status: string
  QuantityIn: number
  QuantityOut: number
  CheckInTime: string
  CheckInCategory: string
  CheckInByName: string
  CheckOutTime: string
  CheckOutCategory: string
  CheckOutByName: string
  Note: string
}

function formatTime(dateStr: string | null): string {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  return d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' })
}

function formatDateTime(dateStr: string | null): string {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  return d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' }) + ' ' +
    d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
}

function isoToDateTimeLocal(dateStr: string | null): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return ''
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  const h = String(d.getUTCHours()).padStart(2, '0')
  const min = String(d.getUTCMinutes()).padStart(2, '0')
  return `${y}-${m}-${day}T${h}:${min}`
}

function calcDuration(checkIn: string | null, checkOut: string | null): string {
  if (!checkIn && !checkOut) return '—'
  const start = checkIn ? new Date(checkIn) : null
  const end = checkOut ? new Date(checkOut) : new Date()

  if (!start) return '—'

  const diffMs = end.getTime() - start.getTime()
  if (diffMs < 0) return '—'

  const totalMins = Math.floor(diffMs / 60000)
  const hours = Math.floor(totalMins / 60)
  const mins = totalMins % 60

  if (hours > 24) {
    const days = Math.floor(hours / 24)
    return `${days} วัน ${hours % 24} ชม.`
  }
  if (hours > 0) return `${hours} ชม. ${mins} นาที`
  return `${mins} นาที`
}

function maskName(name: string | null): string {
  if (!name) return '—'
  const parts = name.trim().split(/\s+/)
  return parts[0] || name
}

function isNewCarRecord(log: GateLog): boolean {
  return log.VehicleRef === 'รถใหม่' || (log.VehicleRef?.includes('รถใหม่') ?? false) || log.QuantityIn > 1 || log.QuantityOut > 1
}

function getStatusBadge(status: string, remaining: number = 0, isNewCar: boolean = false) {
  switch (status) {
    case 'IN':
      if (isNewCar && remaining > 0) {
        return { label: `🔵 ในลาน (${remaining} คัน)`, bg: 'bg-blue-50 text-blue-700 border-blue-200' }
      }
      return { label: '🔵 อยู่ในลาน', bg: 'bg-blue-50 text-blue-700 border-blue-200' }
    case 'OUT':
      return { label: '✅ ออกครบแล้ว', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
    case 'OUT_ONLY':
      return { label: '🟡 ออก (ไม่มีเข้า)', bg: 'bg-amber-50 text-amber-700 border-amber-200' }
    case 'CANCELLED':
      return { label: '❌ ยกเลิก', bg: 'bg-red-50 text-red-600 border-red-200' }
    default:
      return { label: status, bg: 'bg-gray-50 text-gray-600 border-gray-200' }
  }
}

const CHECK_IN_CATEGORIES = ['เช็คระยะ', 'ส่งซ่อม', 'รถใหม่', 'รถยึด', 'ตรวจสภาพ', 'สลับคัน', 'อื่นๆ']
const CHECK_OUT_CATEGORIES = ['ซ่อมเสร็จ', 'ส่งมอบ', 'ลูกค้ารับรถ', 'ย้ายไปอู่', 'สไลด์ไปศูนย์', 'คืนรถ', 'อื่นๆ']

function GateMonitorContent() {
  const [logs, setLogs] = useState<GateLog[]>([])
  const [stats, setStats] = useState<GateStats>({
    totalToday: 0,
    totalVehiclesInToday: 0,
    inYard: 0,
    inYardNewCars: 0,
    inYardPlateCars: 0,
    outPaired: 0,
    outOnly: 0,
    cancelled: 0,
  })
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)

  // Filters
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState('ALL') // 'ALL' | 'NEW_CAR' | 'PLATE'
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  // Modals
  const [selectedMessage, setSelectedMessage] = useState<{ title: string; text: string; sender: string; time: string } | null>(null)
  const [editingLog, setEditingLog] = useState<EditFormState | null>(null)
  const [deletingLog, setDeletingLog] = useState<GateLog | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Auto-refresh
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [nextRefreshIn, setNextRefreshIn] = useState(180) // 3 min
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Toast auto-clear
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), 4000)
      return () => clearTimeout(t)
    }
  }, [toast])

  // Set default date to today (local time)
  useEffect(() => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    const today = `${year}-${month}-${day}`
    setStartDate(today)
    setEndDate(today)
  }, [])

  const buildFilterParams = useCallback((pageNum: number, pageSize: number) => {
    const params = new URLSearchParams({ page: String(pageNum), limit: String(pageSize) })
    if (search) params.append('search', search)
    if (statusFilter !== 'ALL') params.append('status', statusFilter)
    if (vehicleTypeFilter !== 'ALL') params.append('vehicleType', vehicleTypeFilter)
    if (startDate) params.append('startDate', startDate)
    if (endDate) params.append('endDate', endDate)
    return params
  }, [search, statusFilter, vehicleTypeFilter, startDate, endDate])

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const params = buildFilterParams(page, 50)
      const res = await fetch(`/api/gate-logs?${params.toString()}`)
      const data = await res.json()

      if (res.ok) {
        setLogs(data.logs || [])
        setTotal(data.total || 0)
        setTotalPages(data.totalPages || 1)
        if (data.stats) setStats(data.stats)
        setLastUpdated(new Date())
        setNextRefreshIn(180)
      }
    } catch (err) {
      console.error('Failed to fetch gate logs:', err)
    } finally {
      setLoading(false)
    }
  }, [page, buildFilterParams])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  // Auto-refresh every 3 minutes
  useEffect(() => {
    intervalRef.current = setInterval(fetchLogs, 3 * 60 * 1000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [fetchLogs])

  // Countdown
  useEffect(() => {
    countdownRef.current = setInterval(() => {
      setNextRefreshIn(prev => (prev > 0 ? prev - 1 : 180))
    }, 1000)
    return () => { if (countdownRef.current) clearInterval(countdownRef.current) }
  }, [])

  const handleSearchChange = (val: string) => { setSearch(val); setPage(1) }
  const handleStatusFilterChange = (val: string) => { setStatusFilter(val); setPage(1) }
  const handleVehicleTypeFilterChange = (val: string) => { setVehicleTypeFilter(val); setPage(1) }

  // Open Edit Modal
  const handleOpenEdit = (log: GateLog) => {
    setEditingLog({
      GateLogID: log.GateLogID,
      VehicleRef: log.VehicleRef || '',
      VinNo: log.VinNo || '',
      Status: log.Status || 'IN',
      QuantityIn: log.QuantityIn || 1,
      QuantityOut: log.QuantityOut || 0,
      CheckInTime: isoToDateTimeLocal(log.CheckInTime),
      CheckInCategory: log.CheckInCategory || '',
      CheckInByName: log.CheckInByName || '',
      CheckOutTime: isoToDateTimeLocal(log.CheckOutTime),
      CheckOutCategory: log.CheckOutCategory || '',
      CheckOutByName: log.CheckOutByName || '',
      Note: log.Note || '',
    })
  }

  // Submit Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingLog) return

    setIsSaving(true)
    try {
      const res = await fetch('/api/gate-logs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingLog)
      })
      const data = await res.json()

      if (res.ok && data.success) {
        setToast({ type: 'success', message: '✅ บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว' })
        setEditingLog(null)
        fetchLogs()
      } else {
        setToast({ type: 'error', message: data.error || 'บันทึกการแก้ไขไม่สำเร็จ' })
      }
    } catch (err: any) {
      setToast({ type: 'error', message: 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์: ' + err.message })
    } finally {
      setIsSaving(false)
    }
  }

  // Submit Delete
  const handleConfirmDelete = async () => {
    if (!deletingLog) return

    setIsDeleting(true)
    try {
      const res = await fetch(`/api/gate-logs?id=${deletingLog.GateLogID}`, {
        method: 'DELETE'
      })
      const data = await res.json()

      if (res.ok && data.success) {
        setToast({ type: 'success', message: '🗑️ ลบรายการเรียบร้อยแล้ว' })
        setDeletingLog(null)
        fetchLogs()
      } else {
        setToast({ type: 'error', message: data.error || 'ลบรายการไม่สำเร็จ' })
      }
    } catch (err: any) {
      setToast({ type: 'error', message: 'เกิดข้อผิดพลาดในการลบรายการ: ' + err.message })
    } finally {
      setIsDeleting(false)
    }
  }

  // Quick Action: Cancel status instead of hard delete
  const handleSetCancelledStatus = async () => {
    if (!deletingLog) return

    setIsDeleting(true)
    try {
      const res = await fetch('/api/gate-logs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: deletingLog.GateLogID, action: 'cancel' })
      })
      const data = await res.json()

      if (res.ok && data.success) {
        setToast({ type: 'success', message: '❌ เปลี่ยนสถานะเป็นยกเลิกแล้ว' })
        setDeletingLog(null)
        fetchLogs()
      } else {
        setToast({ type: 'error', message: data.error || 'ดำเนินการไม่สำเร็จ' })
      }
    } catch (err: any) {
      setToast({ type: 'error', message: 'เกิดข้อผิดพลาด: ' + err.message })
    } finally {
      setIsDeleting(false)
    }
  }

  // Export Excel — ดึงข้อมูลทุกหน้าตามตัวกรองปัจจุบัน (ไม่ใช่แค่หน้าที่แสดงอยู่)
  const fetchAllLogsForExport = async (): Promise<GateLog[]> => {
    const EXPORT_PAGE_SIZE = 1000
    const all: GateLog[] = []
    let pageNum = 1
    let pages = 1
    do {
      const res = await fetch(`/api/gate-logs?${buildFilterParams(pageNum, EXPORT_PAGE_SIZE).toString()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'โหลดข้อมูลสำหรับ Export ไม่สำเร็จ')
      all.push(...(data.logs || []))
      pages = data.totalPages || 1
      pageNum++
    } while (pageNum <= pages)
    return all
  }

  const handleExportExcel = async () => {
    if (exporting) return
    setExporting(true)
    let exportLogs: GateLog[]
    try {
      exportLogs = await fetchAllLogsForExport()
    } catch (err) {
      console.error('Failed to export gate logs:', err)
      setToast({ type: 'error', message: err instanceof Error ? err.message : 'Export ไม่สำเร็จ' })
      setExporting(false)
      return
    }

    const headers = [
      'ข้อมูลรถ / ทะเบียน', 'ประเภทรายการ', 'จำนวนเข้า', 'จำนวนออก', 'คงเหลือในลาน',
      'เหตุผล(เข้า)', 'เวลาเข้า', 'รปภ(เข้า)',
      'เหตุผล(ออก)', 'เวลาออก', 'รปภ(ออก)',
      'ระยะเวลา', 'สถานะ', 'วันที่บันทึก'
    ]

    const rows = exportLogs.map(log => {
      const isNewCar = isNewCarRecord(log)
      const remaining = Math.max(0, log.QuantityIn - log.QuantityOut)
      return [
        log.VehicleRef || (isNewCar ? 'รถใหม่ (ไม่มีทะเบียน)' : '-'),
        isNewCar ? 'รถใหม่ไม่มีทะเบียน' : 'รถมีทะเบียน',
        log.QuantityIn,
        log.QuantityOut,
        log.Status === 'IN' ? remaining : 0,
        log.CheckInCategory || '-',
        log.CheckInTime ? formatDateTime(log.CheckInTime) : '-',
        log.CheckInByName ? maskName(log.CheckInByName) : '-',
        log.CheckOutCategory || '-',
        log.CheckOutTime ? formatDateTime(log.CheckOutTime) : '-',
        log.CheckOutByName ? maskName(log.CheckOutByName) : '-',
        calcDuration(log.CheckInTime, log.CheckOutTime),
        getStatusBadge(log.Status, remaining, isNewCar).label.replace(/[^\u0E00-\u0E7F\w\s()]/g, '').trim(),
        formatDateTime(log.CreateDate),
      ]
    })

    let periodLabel = 'ทั้งหมด'
    if (startDate && endDate) {
      periodLabel = `${startDate} - ${endDate}`
    } else if (startDate) {
      periodLabel = `ตั้งแต่ ${startDate}`
    } else if (endDate) {
      periodLabel = `ถึง ${endDate}`
    }

    exportToExcel({
      reportName: 'บันทึกรถเข้า-ออกลาน (Gate Log)',
      periodLabel,
      headers,
      rows,
      fileName: 'Gate_Log_Report',
    })
    setExporting(false)
  }

  return (
    <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-semibold animate-in fade-in slide-in-from-top-3 duration-200 ${
          toast.type === 'success' 
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
            : 'bg-red-50 text-red-800 border-red-200'
        }`}>
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 text-zinc-400 hover:text-zinc-600 cursor-pointer">✕</button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-zinc-900 flex items-center gap-2.5">
            <span className="text-2xl">🚧</span>
            Gate Log — บันทึกรถเข้า-ออกลาน
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            ติดตามสถานะรถเข้า-ออกลานและคลังรถใหม่แบบ Real-time พร้อมระบบแก้ไขและลบรายการ
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {lastUpdated && (
            <span className="text-xs text-zinc-400">
              อัปเดตล่าสุด {lastUpdated.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · รีเฟรชใน {Math.floor(nextRefreshIn / 60)}:{String(nextRefreshIn % 60).padStart(2, '0')}
            </span>
          )}
          <ExportButton onClick={handleExportExcel} label={exporting ? '⏳ กำลัง Export...' : '📥 Export Excel'} />
          <button
            onClick={fetchLogs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-xl hover:bg-emerald-100 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            รีเฟรช
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Total in yard */}
        <div className="bg-white border border-blue-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-blue-600 font-bold">🔵 รถอยู่ในลานทั้งหมด</span>
            <span className="text-[10px] px-2 py-0.5 bg-blue-50 text-blue-700 rounded-full font-medium border border-blue-200">Real-time</span>
          </div>
          <div className="text-2xl font-black text-blue-700">{stats.inYard} <span className="text-xs font-medium text-blue-500">คัน</span></div>
          <div className="text-[10px] text-zinc-400 mt-1 flex items-center gap-2">
            <span>🚗 มีทะเบียน: <strong className="text-zinc-600">{stats.inYardPlateCars}</strong></span>
            <span>·</span>
            <span>✨ รถใหม่: <strong className="text-purple-600">{stats.inYardNewCars}</strong></span>
          </div>
        </div>

        {/* New cars remaining */}
        <div className="bg-white border border-purple-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-purple-600 font-bold">✨ รถใหม่ในลาน (ไม่มีทะเบียน)</span>
            <span className="text-[10px] px-2 py-0.5 bg-purple-50 text-purple-700 rounded-full font-medium border border-purple-200">Batch FIFO</span>
          </div>
          <div className="text-2xl font-black text-purple-700">{stats.inYardNewCars} <span className="text-xs font-medium text-purple-500">คัน</span></div>
          <div className="text-[10px] text-zinc-400 mt-1">
            ตัดยอดอัตโนมัติเมื่อ รปภ บันทึกรถใหม่ออก
          </div>
        </div>

        {/* Out today */}
        <div className="bg-white border border-emerald-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-emerald-600 font-bold">✅ รถออกแล้ว (วันนี้)</span>
            <span className="text-[10px] px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-medium border border-emerald-200">วันนี้</span>
          </div>
          <div className="text-2xl font-black text-emerald-700">{stats.outPaired} <span className="text-xs font-medium text-emerald-500">คัน</span></div>
          <div className="text-[10px] text-zinc-400 mt-1">
            {stats.outOnly > 0 ? `(มี ${stats.outOnly} รายการไม่พบบันทึกเข้า)` : 'จับคู่บันทึกเข้า-ออกครบถ้วน'}
          </div>
        </div>

        {/* Total Entered today */}
        <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-zinc-600 font-bold">📊 รถเข้าลานวันนี้รวม</span>
            <span className="text-[10px] px-2 py-0.5 bg-zinc-100 text-zinc-700 rounded-full font-medium">รวมทั้งหมด</span>
          </div>
          <div className="text-2xl font-black text-zinc-800">{stats.totalVehiclesInToday || stats.totalToday} <span className="text-xs font-medium text-zinc-500">คัน</span></div>
          <div className="text-[10px] text-zinc-400 mt-1">
            รวม {stats.totalToday} เรคคอร์ดที่บันทึกวันนี้
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-wrap gap-3 items-end">
          {/* Search */}
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">🔍 ค้นหา (ทะเบียน, VIN, รปภ, เหตุผล)</label>
            <input
              type="text"
              value={search}
              onChange={e => handleSearchChange(e.target.value)}
              placeholder="เช่น ทอ-4905, รถใหม่, ช่างเอ..."
              className="w-full px-3 py-1.5 text-xs border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none transition"
            />
          </div>

          {/* Vehicle Type Filter */}
          <div className="min-w-[150px]">
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">🚗 ประเภทรถ</label>
            <select
              value={vehicleTypeFilter}
              onChange={e => handleVehicleTypeFilterChange(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none transition bg-white font-medium"
            >
              <option value="ALL">ทั้งหมด (ทุกประเภท)</option>
              <option value="NEW_CAR">✨ รถใหม่ (ไม่มีทะเบียน)</option>
              <option value="PLATE">🚗 รถมีทะเบียนปกติ</option>
            </select>
          </div>

          {/* Status Filter */}
          <div className="min-w-[140px]">
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">📌 สถานะ</label>
            <select
              value={statusFilter}
              onChange={e => handleStatusFilterChange(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none transition bg-white"
            >
              <option value="ALL">ทุกสถานะ</option>
              <option value="IN">🔵 อยู่ในลาน</option>
              <option value="OUT">✅ ออกแล้ว</option>
              <option value="OUT_ONLY">🟡 ออก (ไม่มีเข้า)</option>
              <option value="CANCELLED">❌ ยกเลิก</option>
            </select>
          </div>

          {/* Date Range */}
          <div className="min-w-[130px]">
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">📅 จากวันที่</label>
            <input
              type="date"
              value={startDate}
              onChange={e => { setStartDate(e.target.value); setPage(1) }}
              className="w-full px-3 py-1.5 text-xs border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none transition"
            />
          </div>
          <div className="min-w-[130px]">
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">📅 ถึงวันที่</label>
            <input
              type="date"
              value={endDate}
              onChange={e => { setEndDate(e.target.value); setPage(1) }}
              className="w-full px-3 py-1.5 text-xs border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none transition"
            />
          </div>

          {/* Reset */}
          <button
            onClick={() => {
              setSearch('')
              setStatusFilter('ALL')
              setVehicleTypeFilter('ALL')
              const now = new Date()
              const year = now.getFullYear()
              const month = String(now.getMonth() + 1).padStart(2, '0')
              const day = String(now.getDate()).padStart(2, '0')
              const today = `${year}-${month}-${day}`
              setStartDate(today)
              setEndDate(today)
              setPage(1)
            }}
            className="px-3 py-1.5 text-xs font-medium text-zinc-600 bg-zinc-100 border border-zinc-200 rounded-xl hover:bg-zinc-200 transition cursor-pointer"
          >
            ล้างตัวกรอง
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-zinc-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-zinc-50 border-b border-zinc-200">
              <tr>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">ข้อมูลรถ / ทะเบียน</th>
                <th className="text-center px-4 py-3 font-semibold text-zinc-600">จำนวน (เข้า / ออก / เหลือ)</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">เหตุผล (เข้า)</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">เวลาเข้า</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">รปภ (เข้า)</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">เหตุผล (ออก)</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">เวลาออก</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">รปภ (ออก)</th>
                <th className="text-left px-4 py-3 font-semibold text-zinc-600">ระยะเวลา</th>
                <th className="text-center px-4 py-3 font-semibold text-zinc-600">สถานะ</th>
                <th className="text-center px-4 py-3 font-semibold text-zinc-600">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="text-center py-12">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                      <span className="text-zinc-400 text-xs">กำลังโหลดข้อมูล...</span>
                    </div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={11} className="text-center py-12 text-zinc-400">
                    ไม่พบข้อมูลรายการรถเข้า-ออกตามเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                logs.map(log => {
                  const isNewCar = isNewCarRecord(log)
                  const remaining = Math.max(0, log.QuantityIn - log.QuantityOut)
                  const badge = getStatusBadge(log.Status, remaining, isNewCar)
                  const isInYard = log.Status === 'IN'

                  return (
                    <tr key={log.GateLogID} className={`hover:bg-zinc-50/80 transition ${isInYard ? (isNewCar ? 'bg-purple-50/20' : 'bg-blue-50/30') : ''}`}>
                      {/* ข้อมูลรถ / ทะเบียน */}
                      <td className="px-4 py-3">
                        {isNewCar ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-100 text-purple-800 text-[11px] font-bold rounded-lg border border-purple-200 shadow-2xs">
                              <span>✨</span>
                              รถใหม่ (ไม่มีทะเบียน)
                            </span>
                            {log.VinNo && (
                              <div className="text-[10px] text-zinc-500 font-mono mt-1">VIN: {log.VinNo}</div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-zinc-900 text-sm tracking-wide">{log.VehicleRef || '—'}</div>
                            {log.VinNo && (
                              <div className="text-[10px] text-zinc-400 font-mono mt-0.5">{log.VinNo}</div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* จำนวน (เข้า / ออก / เหลือ) */}
                      <td className="px-4 py-3 text-center">
                        {isNewCar || log.QuantityIn > 1 || log.QuantityOut > 0 ? (
                          <div className="inline-flex flex-col items-center">
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded font-bold border border-blue-200" title="จำนวนเข้า">
                                📥 {log.QuantityIn}
                              </span>
                              <span className="text-zinc-300">/</span>
                              <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded font-bold border border-emerald-200" title="จำนวนออก">
                                📤 {log.QuantityOut}
                              </span>
                            </div>
                            {isInYard && remaining > 0 && (
                              <div className="mt-1 px-2 py-0.5 bg-amber-50 text-amber-800 text-[10px] font-bold rounded-full border border-amber-200">
                                🟡 เหลือในลาน {remaining} คัน
                              </div>
                            )}
                            {log.Status === 'OUT' && (
                              <div className="mt-1 text-[10px] text-emerald-600 font-medium">
                                ครบทุกคันแล้ว
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-600 font-medium">1 คัน</span>
                        )}
                      </td>

                      {/* เหตุผล (เข้า) */}
                      <td className="px-4 py-3">
                        {log.CheckInCategory ? (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-block px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-semibold rounded-lg border border-blue-200">
                              {log.CheckInCategory}
                            </span>
                            {log.CheckInMessage && (
                              <button
                                onClick={() => setSelectedMessage({
                                  title: '💬 ข้อความรายงานตอนเข้า (รปภ)',
                                  text: log.CheckInMessage || '',
                                  sender: maskName(log.CheckInByName),
                                  time: formatDateTime(log.CheckInTime)
                                })}
                                className="text-zinc-400 hover:text-blue-600 transition cursor-pointer"
                                title="ดูข้อความต้นฉบับ LINE"
                              >
                                💬
                              </button>
                            )}
                          </div>
                        ) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* เวลาเข้า */}
                      <td className="px-4 py-3 text-zinc-600">
                        {log.CheckInTime ? (
                          <div>
                            <div className="font-semibold text-zinc-800">{formatTime(log.CheckInTime)}</div>
                            <div className="text-[10px] text-zinc-400">{formatDate(log.CheckInTime)}</div>
                          </div>
                        ) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* รปภ (เข้า) */}
                      <td className="px-4 py-3 text-zinc-600 font-medium">
                        {log.CheckInByName ? maskName(log.CheckInByName) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* เหตุผล (ออก) */}
                      <td className="px-4 py-3">
                        {log.CheckOutCategory ? (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-block px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-semibold rounded-lg border border-emerald-200">
                              {log.CheckOutCategory}
                            </span>
                            {log.CheckOutMessage && (
                              <button
                                onClick={() => setSelectedMessage({
                                  title: '💬 ข้อความรายงานตอนออก (รปภ)',
                                  text: log.CheckOutMessage || '',
                                  sender: maskName(log.CheckOutByName),
                                  time: formatDateTime(log.CheckOutTime)
                                })}
                                className="text-zinc-400 hover:text-emerald-600 transition cursor-pointer"
                                title="ดูข้อความต้นฉบับ LINE"
                              >
                                💬
                              </button>
                            )}
                          </div>
                        ) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* เวลาออก */}
                      <td className="px-4 py-3 text-zinc-600">
                        {log.CheckOutTime ? (
                          <div>
                            <div className="font-semibold text-zinc-800">{formatTime(log.CheckOutTime)}</div>
                            <div className="text-[10px] text-zinc-400">{formatDate(log.CheckOutTime)}</div>
                          </div>
                        ) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* รปภ (ออก) */}
                      <td className="px-4 py-3 text-zinc-600 font-medium">
                        {log.CheckOutByName ? maskName(log.CheckOutByName) : <span className="text-zinc-300">—</span>}
                      </td>

                      {/* ระยะเวลา */}
                      <td className="px-4 py-3">
                        <span className={`font-medium ${isInYard ? 'text-blue-600 font-semibold' : 'text-zinc-600'}`}>
                          {calcDuration(log.CheckInTime, log.CheckOutTime)}
                          {isInYard && <span className="text-[10px] text-blue-500 block font-normal">กำลังจอดอยู่...</span>}
                        </span>
                      </td>

                      {/* สถานะ */}
                      <td className="px-4 py-3 text-center">
                        <span className={`inline-block px-2.5 py-1 text-[10px] font-bold rounded-full border shadow-2xs ${badge.bg}`}>
                          {badge.label}
                        </span>
                      </td>

                      {/* จัดการ (Actions) */}
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenEdit(log)}
                            className="p-1.5 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            title="แก้ไขรายละเอียด"
                          >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => setDeletingLog(log)}
                            className="p-1.5 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                            title="ลบรายการ"
                          >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-zinc-500">
            แสดง {logs.length} จากทั้งหมด {total} รายการ
          </span>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            totalItems={total}
            itemsPerPage={50}
            onPageChange={(p) => setPage(p)}
          />
        </div>
      )}

      {/* ── Modal: Edit Gate Log ── */}
      {editingLog && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-zinc-200 animate-in fade-in zoom-in-95 duration-150 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <h3 className="text-base font-bold text-zinc-900 flex items-center gap-2">
                <span>✏️</span>
                แก้ไขข้อมูลบันทึกรถเข้า-ออก (ID: #{editingLog.GateLogID})
              </h3>
              <button
                onClick={() => setEditingLog(null)}
                className="text-zinc-400 hover:text-zinc-600 text-lg leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4 text-xs">
              {/* Row 1: Vehicle Ref & VIN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-zinc-700">🚗 ทะเบียน / ข้อมูลรถ <span className="text-red-500">*</span></label>
                    <button
                      type="button"
                      onClick={() => setEditingLog({ ...editingLog, VehicleRef: 'รถใหม่' })}
                      className="text-[10px] text-purple-600 font-bold hover:underline cursor-pointer"
                    >
                      + รถใหม่ (ไม่มีทะเบียน)
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={editingLog.VehicleRef}
                    onChange={e => setEditingLog({ ...editingLog, VehicleRef: e.target.value })}
                    placeholder="เช่น ทอ-4905 หรือ รถใหม่"
                    className="w-full px-3 py-2 border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none font-medium"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">🔢 เลขตัวถัง (VIN)</label>
                  <input
                    type="text"
                    value={editingLog.VinNo}
                    onChange={e => setEditingLog({ ...editingLog, VinNo: e.target.value })}
                    placeholder="เช่น LSJA123..."
                    className="w-full px-3 py-2 border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none font-mono"
                  />
                </div>
              </div>

              {/* Row 2: Status & Quantities */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-zinc-50 p-3 rounded-xl border border-zinc-200">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">📌 สถานะ</label>
                  <select
                    value={editingLog.Status}
                    onChange={e => setEditingLog({ ...editingLog, Status: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300 font-medium"
                  >
                    <option value="IN">🔵 อยู่ในลาน (IN)</option>
                    <option value="OUT">✅ ออกครบแล้ว (OUT)</option>
                    <option value="OUT_ONLY">🟡 ออกไม่มีเข้า (OUT_ONLY)</option>
                    <option value="CANCELLED">❌ ยกเลิก (CANCELLED)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">📥 จำนวนเข้า (คัน)</label>
                  <input
                    type="number"
                    min="1"
                    value={editingLog.QuantityIn}
                    onChange={e => setEditingLog({ ...editingLog, QuantityIn: parseInt(e.target.value, 10) || 1 })}
                    className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">📤 จำนวนออก (คัน)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingLog.QuantityOut}
                    onChange={e => setEditingLog({ ...editingLog, QuantityOut: parseInt(e.target.value, 10) || 0 })}
                    className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                  />
                </div>
              </div>

              {/* Section: Check In Info */}
              <div className="p-3 bg-blue-50/40 rounded-xl border border-blue-100 space-y-2.5">
                <div className="font-bold text-blue-900 flex items-center gap-1.5">
                  <span>📥 ข้อมูลตอนเข้าลาน (Check In)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">วันเวลาเข้า</label>
                    <input
                      type="datetime-local"
                      value={editingLog.CheckInTime}
                      onChange={e => setEditingLog({ ...editingLog, CheckInTime: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">ชื่อ รปภ / ผู้บันทึก (เข้า)</label>
                    <input
                      type="text"
                      value={editingLog.CheckInByName}
                      onChange={e => setEditingLog({ ...editingLog, CheckInByName: e.target.value })}
                      placeholder="เช่น รปภ สมชาย"
                      className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">เหตุผล / หมวดหมู่งานตอนเข้า</label>
                  <input
                    type="text"
                    value={editingLog.CheckInCategory}
                    onChange={e => setEditingLog({ ...editingLog, CheckInCategory: e.target.value })}
                    placeholder="เช่น เช็คระยะ, ส่งซ่อม, รถใหม่เข้าลาน"
                    className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300 mb-1.5"
                  />
                  <div className="flex flex-wrap gap-1">
                    {CHECK_IN_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setEditingLog({ ...editingLog, CheckInCategory: cat })}
                        className="px-2 py-0.5 bg-blue-100/70 hover:bg-blue-200 text-blue-800 rounded text-[10px] transition cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Section: Check Out Info */}
              <div className="p-3 bg-emerald-50/40 rounded-xl border border-emerald-100 space-y-2.5">
                <div className="font-bold text-emerald-900 flex items-center justify-between">
                  <span>📤 ข้อมูลตอนออกลาน (Check Out)</span>
                  {editingLog.CheckOutTime && (
                    <button
                      type="button"
                      onClick={() => setEditingLog({ ...editingLog, CheckOutTime: '', CheckOutCategory: '', CheckOutByName: '', QuantityOut: 0, Status: 'IN' })}
                      className="text-[10px] text-red-600 hover:underline font-normal cursor-pointer"
                    >
                      ล้างข้อมูลออก (ตั้งเป็นยังไม่ออก)
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">วันเวลาออก</label>
                    <input
                      type="datetime-local"
                      value={editingLog.CheckOutTime}
                      onChange={e => setEditingLog({ ...editingLog, CheckOutTime: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-zinc-700 mb-1">ชื่อ รปภ / ผู้บันทึก (ออก)</label>
                    <input
                      type="text"
                      value={editingLog.CheckOutByName}
                      onChange={e => setEditingLog({ ...editingLog, CheckOutByName: e.target.value })}
                      placeholder="เช่น รปภ สมศักดิ์"
                      className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 mb-1">เหตุผล / หมวดหมู่งานตอนออก</label>
                  <input
                    type="text"
                    value={editingLog.CheckOutCategory}
                    onChange={e => setEditingLog({ ...editingLog, CheckOutCategory: e.target.value })}
                    placeholder="เช่น ซ่อมเสร็จ, ส่งมอบ, ลูกค้ารับรถ, ย้ายไปอู่"
                    className="w-full px-2.5 py-1.5 border border-zinc-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-300 mb-1.5"
                  />
                  <div className="flex flex-wrap gap-1">
                    {CHECK_OUT_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setEditingLog({ ...editingLog, CheckOutCategory: cat })}
                        className="px-2 py-0.5 bg-emerald-100/70 hover:bg-emerald-200 text-emerald-800 rounded text-[10px] transition cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Note */}
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">📝 บันทึกเพิ่มเติม / หมายเหตุ</label>
                <textarea
                  rows={2}
                  value={editingLog.Note}
                  onChange={e => setEditingLog({ ...editingLog, Note: e.target.value })}
                  placeholder="เช่น รปภ พิมพ์ทะเบียนผิด ทำการแก้ไขโดยแอดมิน"
                  className="w-full px-3 py-2 border border-zinc-300 rounded-xl focus:ring-2 focus:ring-blue-300 focus:border-blue-400 outline-none"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-medium text-zinc-600 bg-zinc-100 hover:bg-zinc-200 rounded-xl transition cursor-pointer disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSaving ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      กำลังบันทึก...
                    </>
                  ) : (
                    '💾 บันทึกการแก้ไข'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Delete Confirmation ── */}
      {deletingLog && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-zinc-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-xl shrink-0">
                🗑️
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900">
                  ยืนยันการลบรายการ Gate Log (ID: #{deletingLog.GateLogID})
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  ต้องการลบรายการนี้ออกจากระบบอย่างถาวรหรือไม่?
                </p>
              </div>
            </div>

            <div className="bg-zinc-50 rounded-xl p-3.5 border border-zinc-200 text-xs space-y-1.5 mb-5 font-mono">
              <div>🚗 <strong>รถ/ทะเบียน:</strong> {deletingLog.VehicleRef || 'รถใหม่ (ไม่มีทะเบียน)'}</div>
              {deletingLog.VinNo && <div>🔢 <strong>VIN:</strong> {deletingLog.VinNo}</div>}
              <div>📥 <strong>เข้า:</strong> {formatDateTime(deletingLog.CheckInTime)} ({deletingLog.CheckInCategory || '-'})</div>
              {deletingLog.CheckOutTime && <div>📤 <strong>ออก:</strong> {formatDateTime(deletingLog.CheckOutTime)} ({deletingLog.CheckOutCategory || '-'})</div>}
              <div>👤 <strong>ผู้บันทึก:</strong> {maskName(deletingLog.CheckInByName || deletingLog.CheckOutByName)}</div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="w-full py-2.5 px-4 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    กำลังลบรายการ...
                  </>
                ) : (
                  '🗑️ ยืนยันลบรายการนี้ถาวร'
                )}
              </button>

              <button
                onClick={handleSetCancelledStatus}
                disabled={isDeleting}
                className="w-full py-2 px-4 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                ❌ เปลี่ยนเป็นสถานะยกเลิกแทน (ไม่ลบข้อมูล)
              </button>

              <button
                onClick={() => setDeletingLog(null)}
                disabled={isDeleting}
                className="w-full py-2 px-4 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-xl text-xs font-medium transition cursor-pointer disabled:opacity-50"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Original LINE Message ── */}
      {selectedMessage && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-zinc-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
                {selectedMessage.title}
              </h3>
              <button
                onClick={() => setSelectedMessage(null)}
                className="text-zinc-400 hover:text-zinc-600 text-lg leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 text-xs text-zinc-800 whitespace-pre-wrap font-mono mb-4 leading-relaxed">
              {selectedMessage.text}
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-400 border-t border-zinc-100 pt-3">
              <span>👤 ผู้ส่ง: <strong className="text-zinc-600">{selectedMessage.sender}</strong></span>
              <span>🕐 เวลา: {selectedMessage.time}</span>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setSelectedMessage(null)}
                className="px-4 py-1.5 bg-zinc-900 text-white rounded-xl text-xs font-medium hover:bg-zinc-800 transition cursor-pointer"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function GateMonitorPage() {
  return (
    <AuthGuard>
      <GateMonitorContent />
    </AuthGuard>
  )
}

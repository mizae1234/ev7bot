'use client'

import React from 'react'
import type {
  BacklogMonthSnapshot,
  SeriesLegendOption,
} from '@/lib/performance/maintenance-backlog-types'

interface BacklogExecutiveMatrixProps {
  snapshots: BacklogMonthSnapshot[]
  insuranceTierOptions: SeriesLegendOption[]
  insuranceCompanyOptions: SeriesLegendOption[]
  onSelectMonthDrilldown: (monthKey: string, mode: 'backlog' | 'completed') => void
}

interface MatrixRowSpec {
  id: string
  label: string
  unit: string
  mode: 'backlog' | 'completed'
  highlight?: 'primary' | 'danger' | 'sub'
  getValue: (s: BacklogMonthSnapshot) => number
  isDecimal?: boolean
}

export function BacklogExecutiveMatrix({
  snapshots,
  insuranceTierOptions,
  insuranceCompanyOptions,
  onSelectMonthDrilldown,
}: BacklogExecutiveMatrixProps) {
  const sections: Array<{
    groupTitle: string
    accentClass: string
    rows: MatrixRowSpec[]
  }> = [
    {
      groupTitle: '1. ยอดค้างซ่อม ณ สิ้นเดือน แยกสถานะสัญญา & รถทดแทน',
      accentClass: 'bg-indigo-50/80 text-indigo-900',
      rows: [
        {
          id: 'total-backlog',
          label: 'รถค้างซ่อมรวม ณ สิ้นเดือน',
          unit: 'คัน',
          mode: 'backlog',
          highlight: 'primary',
          getValue: (s) => s.totalBacklogCars,
        },
        {
          id: 'contract-total',
          label: 'เป็นรถที่มีสัญญาเช่ารวม',
          unit: 'คัน',
          mode: 'backlog',
          getValue: (s) => s.withContractTotal,
        },
        {
          id: 'with-replacement',
          label: '↳ มีสัญญา (มีรถทดแทน)',
          unit: 'คัน',
          mode: 'backlog',
          highlight: 'sub',
          getValue: (s) => s.withReplacement,
        },
        {
          id: 'contract-no-repl',
          label: '↳ มีสัญญา (ไม่มีรถทดแทน)',
          unit: 'คัน',
          mode: 'backlog',
          highlight: 'sub',
          getValue: (s) => s.contractWithoutReplacement,
        },
        {
          id: 'no-owner',
          label: 'เป็นรถที่ไม่มีเจ้าของ (รถว่าง / ปรับสภาพ)',
          unit: 'คัน',
          mode: 'backlog',
          getValue: (s) => s.noOwner,
        },
        {
          id: 'backlog-over-30',
          label: 'รถที่ค้างซ่อมสะสมเกิน 30 วัน (ณ สิ้นเดือน)',
          unit: 'คัน',
          mode: 'backlog',
          highlight: 'danger',
          getValue: (s) => s.backlogAgingOver30,
        },
      ],
    },
    {
      groupTitle: '2. ประกันภัยของรถค้างซ่อม ณ สิ้นเดือน (ชั้นประกัน & บริษัทประกัน)',
      accentClass: 'bg-emerald-50/80 text-emerald-900',
      rows: [
        ...insuranceTierOptions.map<MatrixRowSpec>((t) => ({
          id: `tier-${t.code}`,
          label: `ชั้นประกัน: ${t.label}`,
          unit: 'คัน',
          mode: 'backlog',
          getValue: (s) => s.insuranceByTier[t.code] || 0,
        })),
        ...insuranceCompanyOptions.map<MatrixRowSpec>((c) => ({
          id: `comp-${c.code}`,
          label: `บริษัท: ${c.label}`,
          unit: 'คัน',
          mode: 'backlog',
          highlight: 'sub',
          getValue: (s) => s.insuranceByCompany[c.code] || 0,
        })),
        {
          id: 'has-claim-no',
          label: 'มีเลขเคลมประกันระบุบนใบงาน',
          unit: 'คัน',
          mode: 'backlog',
          getValue: (s) => s.hasClaimNumberCount,
        },
      ],
    },
    {
      groupTitle: '3. รถที่ซ่อมเสร็จในแต่ละเดือน แยกระยะเวลาซ่อม (SLA Turnaround)',
      accentClass: 'bg-sky-50/80 text-sky-900',
      rows: [
        {
          id: 'comp-total',
          label: 'ซ่อมเสร็จรวมทั้งเดือน',
          unit: 'คัน',
          mode: 'completed',
          highlight: 'primary',
          getValue: (s) => s.completedTotalCars,
        },
        {
          id: 'comp-7',
          label: 'ซ่อมเสร็จ ภายใน 7 วัน (0–7 วัน)',
          unit: 'คัน',
          mode: 'completed',
          getValue: (s) => s.completedWithin7Days,
        },
        {
          id: 'comp-14',
          label: 'ซ่อมเสร็จ 8–14 วัน (ภายใน 14 วัน)',
          unit: 'คัน',
          mode: 'completed',
          getValue: (s) => s.completed8To14Days,
        },
        {
          id: 'comp-30',
          label: 'ซ่อมเสร็จ 15–30 วัน (ภายใน 30 วัน)',
          unit: 'คัน',
          mode: 'completed',
          getValue: (s) => s.completed15To30Days,
        },
        {
          id: 'comp-gt-30',
          label: 'ซ่อมเสร็จ เกิน 30 วัน (>30 วัน)',
          unit: 'คัน',
          mode: 'completed',
          highlight: 'danger',
          getValue: (s) => s.completedOver30Days,
        },
        {
          id: 'comp-avg-days',
          label: 'เวลาซ่อมเสร็จเฉลี่ย (MTTR)',
          unit: 'วัน',
          mode: 'completed',
          isDecimal: true,
          getValue: (s) => s.avgCompletedRepairDays,
        },
      ],
    },
  ]

  return (
    <div className="rounded-3xl border border-slate-200/90 bg-white/95 shadow-xs overflow-hidden">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
            📋 ตารางสรุปเทรนด์งานค้างซ่อม ณ สิ้นเดือน และเวลาซ่อมเสร็จ
          </h4>
          <p className="text-xs text-slate-500">
            คลิกที่หัวคอลัมน์เดือน หรือตัวเลขในตาราง เพื่อเปิดดูรายชื่อทะเบียนรถรายคันของเดือนนั้นได้ทันที
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <th className="sticky left-0 z-10 bg-slate-50 text-left px-4 py-3 font-extrabold min-w-[250px]">
                ตัวชี้วัด (Metric)
              </th>
              {snapshots.map((s) => (
                <th
                  key={s.monthKey}
                  onClick={() => onSelectMonthDrilldown(s.monthKey, 'backlog')}
                  title={`คลิกเพื่อดูรายละเอียดรายคันของ ${s.fullLabel}`}
                  className="text-right px-3.5 py-3 font-extrabold min-w-[105px] hover:bg-indigo-50/70 hover:text-indigo-700 transition cursor-pointer"
                >
                  <div>{s.shortLabel}</div>
                  <div className="text-[10px] font-medium text-slate-400">
                    ณ {s.cutoffDate.slice(5)}
                  </div>
                </th>
              ))}
              <th className="text-right px-4 py-3 font-extrabold min-w-[100px] bg-slate-100/70 text-slate-700">
                เปลี่ยนแปลง
                <div className="text-[10px] font-medium text-slate-400">งวดล่าสุด vs ก่อนหน้า</div>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {sections.map((sec) => (
              <React.Fragment key={sec.groupTitle}>
                <tr className={sec.accentClass}>
                  <td
                    colSpan={snapshots.length + 2}
                    className="px-4 py-2 font-extrabold text-[11.5px] tracking-wide"
                  >
                    {sec.groupTitle}
                  </td>
                </tr>

                {sec.rows.map((row) => {
                  const latest = snapshots[snapshots.length - 1]
                  const prev = snapshots.length >= 2 ? snapshots[snapshots.length - 2] : null
                  const latestVal = latest ? row.getValue(latest) : 0
                  const prevVal = prev ? row.getValue(prev) : null
                  const diff =
                    prevVal !== null
                      ? Math.round((latestVal - prevVal) * 10) / 10
                      : null

                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-slate-50/90 transition ${
                        row.highlight === 'primary' ? 'bg-slate-50/50 font-bold' : ''
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 bg-white px-4 py-2.5 ${
                          row.highlight === 'sub'
                            ? 'pl-7 text-slate-600'
                            : row.highlight === 'danger'
                              ? 'text-rose-700 font-bold'
                              : row.highlight === 'primary'
                                ? 'text-slate-900 font-extrabold'
                                : 'text-slate-700 font-semibold'
                        }`}
                      >
                        {row.label}{' '}
                        <span className="text-[10.5px] font-normal text-slate-400">
                          ({row.unit})
                        </span>
                      </td>

                      {snapshots.map((s) => {
                        const val = row.getValue(s)
                        return (
                          <td
                            key={s.monthKey}
                            onClick={() => onSelectMonthDrilldown(s.monthKey, row.mode)}
                            className={`text-right px-3.5 py-2.5 tabular-nums cursor-pointer hover:bg-indigo-50/50 ${
                              row.highlight === 'primary'
                                ? 'font-black text-slate-900'
                                : row.highlight === 'danger' && val > 0
                                  ? 'font-bold text-rose-600'
                                  : 'font-semibold text-slate-700'
                            }`}
                          >
                            {row.isDecimal
                              ? val.toFixed(1)
                              : val.toLocaleString()}
                          </td>
                        )
                      })}

                      <td className="text-right px-4 py-2.5 tabular-nums bg-slate-50/60 font-bold">
                        {diff === null ? (
                          <span className="text-slate-400">-</span>
                        ) : diff === 0 ? (
                          <span className="text-slate-400">0</span>
                        ) : (
                          <span
                            className={
                              row.mode === 'backlog' || row.id === 'comp-gt-30' || row.id === 'comp-avg-days'
                                ? diff > 0
                                  ? 'text-rose-600'
                                  : 'text-emerald-600'
                                : diff > 0
                                  ? 'text-emerald-600'
                                  : 'text-amber-600'
                            }
                          >
                            {diff > 0 ? `+${row.isDecimal ? diff.toFixed(1) : diff.toLocaleString()}` : row.isDecimal ? diff.toFixed(1) : diff.toLocaleString()}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

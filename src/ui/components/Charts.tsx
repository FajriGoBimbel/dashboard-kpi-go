import { useState } from 'react'
import { Bar, BarChart, type BarShapeProps, CartesianGrid, LabelList, Legend, Line, LineChart, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { SprintReport, TrendPoint, VelocityPoint } from '../../domain/kpi'
import { monthLabel } from '../../domain/period'
import { fmtDate, fmtHours, fmtNumber } from '../format'

// Warna per mode ada di index.css; divalidasi (kontras & buta warna) untuk latar panel gelap dan terang.
const C = { accent: 'var(--color-chart-1)', soft: 'var(--color-chart-soft)', good: 'var(--color-chart-2)', muted: 'var(--color-muted)', grid: 'var(--color-line)' }
const TICK = { fontSize: 11, fill: C.muted }
const TIP = { contentStyle: { background: 'var(--color-raised)', border: '1px solid var(--color-field)', borderRadius: 6 }, itemStyle: { color: 'var(--color-ink)' }, cursor: { fill: 'var(--color-chart-hover)', stroke: 'var(--color-field)' } }
const legendText = (v: string) => <span style={{ color: 'var(--color-ink)' }}>{v}</span>

/** Grafik selalu disertai tabel alternatif (NFR-12). */
function AltTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs text-muted">Tampilkan sebagai tabel</summary>
      <div className="mt-2 max-h-64 overflow-auto print:max-h-none print:overflow-visible">
        <table className="table">
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={j > 0 ? 'text-right tabular-nums' : ''}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

export function VelocityChart({ data }: { data: VelocityPoint[] }) {
  if (!data.length) return <p className="py-10 text-center text-sm text-muted">Belum ada iterasi (field Iteration) pada project.</p>
  return (
    <>
      <div className="h-64" role="img" aria-label="Grafik velocity per sprint: SP direncanakan dan SP selesai">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="title" tick={TICK} interval={0} angle={data.length > 6 ? -20 : 0} textAnchor={data.length > 6 ? 'end' : 'middle'} height={data.length > 6 ? 50 : 30} />
            <YAxis tick={TICK} />
            <Tooltip {...TIP} formatter={(v) => `${fmtNumber(Number(v))} SP`} />
            <Legend formatter={legendText} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="plannedSp" name="Direncanakan" fill={C.soft} radius={[3, 3, 0, 0]} />
            <Bar dataKey="doneSp" name="Selesai (Velocity)" fill={C.accent} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <AltTable
        head={['Sprint', 'Direncanakan (SP)', 'Selesai (SP)', 'Item selesai', 'SP belum lengkap']}
        rows={data.map((d) => [d.title, fmtNumber(d.plannedSp), fmtNumber(d.doneSp), `${d.doneItems}/${d.plannedItems}`, d.spIncomplete])}
      />
    </>
  )
}

export type TrendMetric = 'spDone' | 'throughput' | 'tasks' | 'bugs' | 'workHours'
const TREND_METRICS: { key: TrendMetric; label: string; unit: string }[] = [
  { key: 'spDone', label: 'SP selesai', unit: ' SP' },
  { key: 'throughput', label: 'Production', unit: ' task' },
  { key: 'tasks', label: 'Total task', unit: ' task' },
  { key: 'bugs', label: 'Bug', unit: ' task' },
  { key: 'workHours', label: 'Jam pengerjaan', unit: ' j' },
]
const shortMonth = (ym: string) => `${monthLabel(ym).slice(0, 3)} ${ym.slice(2, 4)}`

/** Tren bulanan satu ukuran (dipilih lewat tombol). Klik bulan untuk memindah periode. */
export function TrendChart({ data, from, to, onMonth }: { data: TrendPoint[]; from: string; to: string; onMonth: (ym: string) => void }) {
  const [metric, setMetric] = useState<TrendMetric>('spDone')
  const m = TREND_METRICS.find((x) => x.key === metric)!
  const inPeriod = (ym: string) => ym >= from && ym <= to
  return (
    <>
      <div className="no-print segmented mb-2 flex-wrap" role="group" aria-label="Ukuran tren">
        {TREND_METRICS.map((x) => (
          <button key={x.key} aria-pressed={metric === x.key} onClick={() => setMetric(x.key)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="h-64 [&_.recharts-surface]:cursor-pointer" role="img" aria-label={`Grafik ${m.label} per bulan`}>
        <ResponsiveContainer>
          <BarChart
            data={data}
            margin={{ top: 22, right: 4, left: 4, bottom: 0 }}
            onClick={(s) => {
              if (s?.activeLabel) onMonth(String(s.activeLabel))
            }}
          >
            <XAxis dataKey="bucket" tick={TICK} tickFormatter={shortMonth} tickLine={false} axisLine={{ stroke: C.grid }} interval="preserveStartEnd" />
            <YAxis hide />
            <Tooltip
              {...TIP}
              cursor={{ fill: 'var(--color-chart-hover)', stroke: 'none' }}
              labelStyle={{ color: 'var(--color-ink)', fontWeight: 600 }}
              labelFormatter={(l) => monthLabel(String(l))}
              formatter={(v) => [metric === 'workHours' ? fmtHours(Number(v)) : `${fmtNumber(Number(v))}${m.unit}`, m.label]}
            />
            <Bar
              dataKey={metric}
              name={m.label}
              maxBarSize={56}
              animationDuration={250}
              shape={(p: BarShapeProps) => <Rectangle {...p} radius={[4, 4, 0, 0]} fill={inPeriod((p.payload as TrendPoint).bucket) ? C.accent : C.soft} />}
            >
              <LabelList dataKey={metric} position="top" fill="var(--color-ink)" fontSize={12} formatter={(v) => (metric === 'workHours' ? `${Math.round(Number(v))}${m.unit}` : fmtNumber(Number(v)))} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="no-print mt-1 text-xs text-muted">Klik bulan pada grafik untuk memindah periode.</p>
      <AltTable
        head={['Bulan', 'SP selesai', 'Production', 'Total task', 'Bug', 'Jam pengerjaan']}
        rows={data.map((d) => [monthLabel(d.bucket), fmtNumber(d.spDone), d.throughput, d.tasks, d.bugs, fmtHours(d.workHours)])}
      />
    </>
  )
}

export function BurnChart({ report }: { report: SprintReport }) {
  return (
    <>
      <div className="h-72" role="img" aria-label="Burndown sprint: sisa SP harian dibandingkan garis ideal">
        <ResponsiveContainer>
          <LineChart data={report.burn} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="date" tick={TICK} tickFormatter={(d: string) => d.slice(5)} />
            <YAxis tick={TICK} />
            <Tooltip {...TIP} labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => `${fmtNumber(Number(v))} SP`} />
            <Legend formatter={legendText} wrapperStyle={{ fontSize: 12 }} />
            <Line type="linear" dataKey="ideal" name="Ideal" stroke={C.muted} strokeDasharray="4 4" dot={false} />
            <Line type="stepAfter" dataKey="remaining" name="Sisa SP" stroke={C.accent} strokeWidth={2} dot={false} connectNulls={false} />
            <Line type="stepAfter" dataKey="done" name="SP selesai (burnup)" stroke={C.good} strokeWidth={2} dot={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <AltTable
        head={['Tanggal', 'Ideal', 'Sisa SP', 'SP selesai']}
        rows={report.burn.map((b) => [b.date, fmtNumber(b.ideal), fmtNumber(b.remaining), fmtNumber(b.done)])}
      />
    </>
  )
}

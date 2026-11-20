import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { SprintReport, TrendPoint, VelocityPoint } from '../../domain/kpi'
import { fmtDate, fmtNumber } from '../format'

const C = { accent: '#2f5bd3', soft: '#a9bcef', good: '#1e7a4f', muted: '#8a909c', grid: '#e3e5ea' }

/** Grafik selalu disertai tabel alternatif (NFR-12). */
function AltTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs text-muted">Tampilkan sebagai tabel</summary>
      <div className="mt-2 max-h-64 overflow-auto">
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
            <XAxis dataKey="title" tick={{ fontSize: 11 }} interval={0} angle={data.length > 6 ? -20 : 0} textAnchor={data.length > 6 ? 'end' : 'middle'} height={data.length > 6 ? 50 : 30} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip formatter={(v) => `${fmtNumber(Number(v))} SP`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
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

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <>
      <div className="h-64" role="img" aria-label="Grafik tren SP selesai dan throughput per periode">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis yAxisId="sp" tick={{ fontSize: 11 }} />
            <YAxis yAxisId="n" orientation="right" tick={{ fontSize: 11 }} allowDecimals={false} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line yAxisId="sp" type="monotone" dataKey="spDone" name="SP selesai" stroke={C.accent} strokeWidth={2} dot={false} />
            <Line yAxisId="n" type="monotone" dataKey="throughput" name="Throughput (item)" stroke={C.good} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <AltTable head={['Periode', 'SP selesai', 'Throughput']} rows={data.map((d) => [d.bucket, fmtNumber(d.spDone), d.throughput])} />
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
            <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => `${fmtNumber(Number(v))} SP`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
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

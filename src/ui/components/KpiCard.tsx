import { KPI_META, type KpiValue } from '../../domain/kpi'
import { fmtHours, fmtKpi, fmtNumber } from '../format'
import { Icon } from './Icon'

function delta(v: KpiValue) {
  if (v.value === null || v.previous === null) return null
  const diff = Math.round((v.value - v.previous) * 100) / 100
  if (diff === 0) return { text: 'sama dengan periode sebelumnya', tone: 'text-muted' }
  const better = KPI_META[v.key].better === 'higher' ? diff > 0 : diff < 0
  const unit = v.unit === 'percent' ? ' poin' : ''
  return { text: `${diff > 0 ? '▲' : '▼'} ${fmtNumber(Math.abs(diff))}${unit} vs sebelumnya`, tone: better ? 'text-good' : 'text-bad' }
}

export interface SparkPoint {
  bucket: string
  value: number
  current: boolean
}

/** Batang mini per bulan; periode terpilih ditonjolkan. Angkanya ada di grafik tren. */
function Spark({ points }: { points: SparkPoint[] }) {
  const max = Math.max(...points.map((p) => p.value), 1)
  return (
    <span className="flex h-9 items-end gap-[3px]" aria-hidden="true">
      {points.map((p) => (
        <span key={p.bucket} className={`w-2 rounded-t-[2px] ${p.current ? 'bg-meter' : 'bg-chart-soft'}`} style={{ height: `${Math.max(6, (p.value / max) * 100)}%` }} />
      ))}
    </span>
  )
}

/** Kartu KPI: nilai, perubahan vs periode sebelumnya, status target (PRD 3.5). Klik untuk item penyusun. */
export function KpiCard({ kpi, spark, onOpen }: { kpi: KpiValue; spark?: SparkPoint[]; onOpen: (k: KpiValue) => void }) {
  const meta = KPI_META[kpi.key]
  const d = delta(kpi)
  return (
    <button type="button" onClick={() => onOpen(kpi)} className="kpi-card group" title={`${meta.description}. Klik untuk melihat item penyusun.`}>
      <span className="flex items-center justify-between gap-2 text-sm text-muted">
        {meta.label}
        <span className="flex items-center text-xs text-accent-ink opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          Lihat task
          <Icon name="right" className="h-3.5 w-3.5" />
        </span>
      </span>
      <span className="flex items-end justify-between gap-3">
        <span className="text-3xl font-bold tracking-tight tabular-nums">{fmtKpi(kpi.value, kpi.unit)}</span>
        {spark && spark.length > 1 && <Spark points={spark} />}
      </span>
      {d && <span className={`text-xs ${d.tone}`}>{d.text}</span>}
      {kpi.stats && kpi.stats.n > 0 && (
        <span className="text-xs text-muted">
          rata-rata {fmtNumber(kpi.stats.mean)} · p85 {fmtNumber(kpi.stats.p85)} · n={kpi.stats.n}
        </span>
      )}
      {(kpi.target || !!kpi.spIncomplete || !!kpi.excluded || !!kpi.estimated) && (
        <span className="mt-1 flex flex-wrap gap-1">
          {kpi.target && (
            <span className={`badge ${kpi.target.met ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>
              Target {kpi.target.comparator === 'gte' ? '≥' : '≤'} {fmtNumber(kpi.target.value)}: {kpi.target.met ? 'tercapai' : 'belum'}
            </span>
          )}
          {!!kpi.spIncomplete && <span className="badge bg-warn-soft text-warn">{kpi.spIncomplete} item SP belum lengkap</span>}
          {!!kpi.excluded && <span className="badge bg-canvas text-muted">{kpi.excluded} item dikecualikan</span>}
          {!!kpi.estimated && <span className="badge bg-canvas text-muted">perkiraan ({kpi.estimated} item)</span>}
        </span>
      )}
      {kpi.workHours !== undefined && (
        <span className="mt-1 text-sm">
          Jam pengerjaan: <strong className="tabular-nums">{fmtHours(kpi.workHours)}</strong>
        </span>
      )}
      {kpi.note && <span className="mt-1 text-xs text-muted">{kpi.note}</span>}
    </button>
  )
}

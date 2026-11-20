import { KPI_META, type KpiValue } from '../../domain/kpi'
import { fmtKpi, fmtNumber } from '../format'

function delta(v: KpiValue) {
  if (v.value === null || v.previous === null) return null
  const diff = Math.round((v.value - v.previous) * 100) / 100
  if (diff === 0) return { text: 'sama dengan periode sebelumnya', tone: 'text-muted' }
  const better = KPI_META[v.key].better === 'higher' ? diff > 0 : diff < 0
  const unit = v.unit === 'percent' ? ' poin' : ''
  return { text: `${diff > 0 ? '▲' : '▼'} ${fmtNumber(Math.abs(diff))}${unit} vs sebelumnya`, tone: better ? 'text-good' : 'text-bad' }
}

/** Kartu KPI: nilai, perubahan vs periode sebelumnya, status target (PRD 3.5). */
export function KpiCard({ kpi, onOpen }: { kpi: KpiValue; onOpen: (k: KpiValue) => void }) {
  const meta = KPI_META[kpi.key]
  const d = delta(kpi)
  return (
    <button
      type="button"
      onClick={() => onOpen(kpi)}
      className="card flex flex-col gap-1 p-4 text-left transition hover:border-accent hover:shadow-sm"
      title={`${meta.description}. Klik untuk melihat item penyusun.`}
    >
      <span className="text-xs font-semibold tracking-wide text-muted uppercase">{meta.label}</span>
      <span className="text-2xl font-semibold tabular-nums">{fmtKpi(kpi.value, kpi.unit)}</span>
      {d && <span className={`text-xs ${d.tone}`}>{d.text}</span>}
      {kpi.stats && kpi.stats.n > 0 && (
        <span className="text-xs text-muted">
          rata-rata {fmtNumber(kpi.stats.mean)} · p85 {fmtNumber(kpi.stats.p85)} · n={kpi.stats.n}
        </span>
      )}
      <div className="mt-1 flex flex-wrap gap-1">
        {kpi.target && (
          <span className={`badge ${kpi.target.met ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>
            Target {kpi.target.comparator === 'gte' ? '≥' : '≤'} {fmtNumber(kpi.target.value)}: {kpi.target.met ? 'tercapai' : 'belum'}
          </span>
        )}
        {!!kpi.spIncomplete && <span className="badge bg-warn-soft text-warn">{kpi.spIncomplete} item SP belum lengkap</span>}
        {!!kpi.excluded && <span className="badge bg-canvas text-muted">{kpi.excluded} item dikecualikan</span>}
        {!!kpi.estimated && <span className="badge bg-canvas text-muted">perkiraan ({kpi.estimated} item)</span>}
      </div>
      {kpi.note && <span className="text-xs text-muted">{kpi.note}</span>}
    </button>
  )
}

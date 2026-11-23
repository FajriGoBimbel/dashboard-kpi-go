import { useState } from 'react'
import { Link } from 'react-router-dom'
import { KPI_KEYS, type KpiKey, type KpiValue } from '../../domain/kpi'

/** Kartu yang disembunyikan sementara dari Overview (KPI tetap dihitung; hapus dari daftar untuk menampilkan lagi). */
const HIDDEN_CARDS = new Set<KpiKey>([
  'velocity',
  'sprint_completion',
  'cycle_time',
  'pr_review_time',
  'wip',
  'pr_merge_time',
  'overdue_rate',
  'lead_time',
  'reopen_bug_rate',
  'data_completeness',
])
const VISIBLE_KPIS = KPI_KEYS.filter((k) => !HIDDEN_CARDS.has(k))
import { useKpis } from '../../kpi/useKpis'
import * as Charts from '../components/Charts'
import { DrillDown } from '../components/DrillDown'
import { FilterBar } from '../components/FilterBar'
import { KpiCard } from '../components/KpiCard'
import { Leaderboard } from '../components/Leaderboard'
import { OpenTasks, RejectedTasks } from '../components/OpenTasks'
import { PageHeader, SyncButton } from '../components/Layout'
import { EmptyState, KpiSkeleton } from '../components/States'
import { periodLabel, useFilters } from '../filters'
import { fmtDate } from '../format'
import { useItemCount, useProjects } from '../hooks'

export function OverviewPage() {
  const { filters, search } = useFilters()
  const count = useItemCount()
  const { result, loading, error } = useKpis(filters)
  const [open, setOpen] = useState<KpiValue | null>(null)
  const projects = useProjects()
  const pTitle = new Map(projects.map((p) => [p.id, p.title]))

  return (
    <>
      <PageHeader
        title="Overview KPI Tim"
        subtitle={`Periode ${periodLabel(filters.from, filters.to) ?? `${fmtDate(filters.from)} – ${fmtDate(filters.to)}`} (field Month/Years project)${result ? ` · dibanding ${periodLabel(result.previousRange.from, result.previousRange.to) ?? `${fmtDate(result.previousRange.from)} – ${fmtDate(result.previousRange.to)}`}` : ''}`}
        actions={
          <>
            <button className="btn" onClick={() => window.print()}>
              Ekspor PDF
            </button>
            <SyncButton />
          </>
        }
      />
      <FilterBar />

      {count === 0 ? (
        <EmptyState />
      ) : (
        <div className="mt-4 space-y-4">
          {error && <p className="card border-bad bg-bad-soft p-3 text-sm text-bad">Gagal menghitung KPI: {error}</p>}

          {result && (result.spIncompleteCount > 0 || result.unmappedStatuses.length > 0) && (
            <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 border-warn/40 bg-warn-soft p-3 text-sm text-warn" role="alert">
              {result.spIncompleteCount > 0 && (
                <span>
                  <strong>{result.spIncompleteCount}</strong> task pada periode ini belum lengkap/tidak dikenal (kategori, level, atau jam), SP-nya tidak dihitung.{' '}
                  <Link to={{ pathname: '/perlu-dilengkapi', search }} className="font-medium underline">
                    Lihat daftar "Perlu dilengkapi"
                  </Link>
                </span>
              )}
              {result.unmappedStatuses.length > 0 && (
                <span>
                  Status belum dipetakan:{' '}
                  {result.unmappedStatuses
                    .map((s) => {
                      const [pid, ...rest] = s.split(':')
                      return `${rest.join(':')} (${pTitle.get(pid) ?? 'project'})`
                    })
                    .join(', ')}
                  . Item terkait dikecualikan dari KPI berbasis status.{' '}
                  <Link to="/pengaturan?tab=status" className="font-medium underline">
                    Petakan status
                  </Link>
                </span>
              )}
            </div>
          )}

          {!result || (loading && !result) ? (
            <KpiSkeleton />
          ) : (
            <section aria-label="Kartu KPI" className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${loading ? 'opacity-60' : ''}`}>
              {VISIBLE_KPIS.map((k) => (
                <KpiCard key={k} kpi={result.kpis[k]} onOpen={setOpen} />
              ))}
            </section>
          )}

          {result && (
            <section className="card p-4" aria-label="Leaderboard anggota">
              <h2 className="mb-3 text-sm font-semibold">Leaderboard anggota</h2>
              <Leaderboard members={result.members} period={periodLabel(filters.from, filters.to) ?? `${fmtDate(filters.from)} – ${fmtDate(filters.to)}`} />
            </section>
          )}

          {result && (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="card p-4">
                <h2 className="mb-2 text-sm font-semibold">Task belum Production ({result.openTaskIds.length})</h2>
                <OpenTasks ids={result.openTaskIds} />
                <RejectedTasks rejected={result.rejected} />
              </section>
              <section className="card p-4">
                <h2 className="mb-2 text-sm font-semibold">Tren SP selesai &amp; throughput</h2>
                <Charts.TrendChart data={result.trend} />
              </section>
            </div>
          )}
          {result && (
            <p className="text-xs text-muted">
              {result.scopeCount} task pada periode (PR tidak dihitung sebagai task) · dihitung dalam {result.computedMs} ms di Web Worker.
            </p>
          )}
        </div>
      )}
      <DrillDown kpi={open} onClose={() => setOpen(null)} />
    </>
  )
}

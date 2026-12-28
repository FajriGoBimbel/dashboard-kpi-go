import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { KPI_KEYS, type KpiKey, type KpiValue, type TrendPoint } from '../../domain/kpi'
import { monthEnd } from '../../domain/period'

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
import { Icon } from '../components/Icon'
import { KpiCard } from '../components/KpiCard'
import { Leaderboard } from '../components/Leaderboard'
import { TaskBoard } from '../components/OpenTasks'
import { PageHeader, SyncButton } from '../components/Layout'
import { Stars } from '../components/Stars'
import { EmptyState, KpiSkeleton } from '../components/States'
import { periodLabel, useFilters } from '../filters'
import { fmtDate } from '../format'
import { useItemCount, useProjects } from '../hooks'

/** Seri bulanan untuk batang mini pada kartu. */
const SPARK: Partial<Record<KpiKey, (p: TrendPoint) => number>> = {
  total_tasks: (p) => p.tasks,
  total_sp_done: (p) => p.spDone,
  bug_tasks: (p) => p.bugs,
  throughput: (p) => p.throughput,
}

/** `noBonus`: halaman pembanding, semua SP dari master saja. */
export function OverviewPage({ noBonus }: { noBonus?: boolean }) {
  const { filters, search, update } = useFilters()
  const count = useItemCount()
  const { result, loading, error } = useKpis({ ...filters, noBonus })
  const [open, setOpen] = useState<KpiValue | null>(null)
  const [memberId, setMemberId] = useState<string | null>(null)
  const tasksRef = useRef<HTMLElement>(null)
  const projects = useProjects()
  const pTitle = new Map(projects.map((p) => [p.id, p.title]))

  const label = (from: string, to: string) => periodLabel(from, to) ?? `${fmtDate(from)} – ${fmtDate(to)}`
  const period = label(filters.from, filters.to)
  const fromM = filters.from.slice(0, 7)
  const toM = filters.to.slice(0, 7)
  const narrowed =
    filters.memberIds.length > 0 || filters.statuses.length > 0 || filters.categories.length > 0 || filters.projectIds.length > 0 || !!filters.iterationId || !!filters.teamId
  const issues = result ? [result.spIncompleteCount > 0 && `${result.spIncompleteCount} task tanpa SP lengkap`, result.unmappedStatuses.length > 0 && `${result.unmappedStatuses.length} status belum dipetakan`].filter(Boolean) : []

  const showTasksOf = (id: string | null) => {
    setMemberId(id)
    if (id) tasksRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <>
      <PageHeader
        title={noBonus ? 'Overview KPI Tim Non Bonus' : 'Overview KPI Tim'}
        subtitle={`${period}${result ? `, dibandingkan dengan ${label(result.previousRange.from, result.previousRange.to)}` : ''}${noBonus ? '. SP dari master saja, tanpa bonus.' : ''}`}
        actions={
          <>
            <button className="btn" onClick={() => window.print()}>
              <Icon name="print" className="h-4 w-4" />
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

          {result && issues.length > 0 && (
            <details className="rounded-lg bg-warn-soft px-4 py-2.5 text-sm text-warn">
              <summary className="cursor-pointer">
                <strong>Perlu dilengkapi:</strong> {issues.join(' dan ')}
              </summary>
              <div className="mt-2 max-w-[90ch] space-y-2 pb-1">
                {result.spIncompleteCount > 0 && (
                  <p>
                    {result.spIncompleteCount} task pada periode ini belum lengkap/tidak dikenal (kategori, level, atau jam), jadi SP-nya tidak dihitung.{' '}
                    <Link to={{ pathname: '/perlu-dilengkapi', search }} className="font-medium underline">
                      Lihat daftar task
                    </Link>
                  </p>
                )}
                {result.unmappedStatuses.length > 0 && (
                  <p>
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
                  </p>
                )}
              </div>
            </details>
          )}

          {!result || (loading && !result) ? (
            <KpiSkeleton />
          ) : (
            <section aria-label="Kartu KPI" className={`kpi-strip card transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {VISIBLE_KPIS.map((k) => {
                const get = SPARK[k]
                return (
                  <KpiCard
                    key={k}
                    kpi={result.kpis[k]}
                    spark={get && result.trend.map((p) => ({ bucket: p.bucket, value: get(p), current: p.bucket >= fromM && p.bucket <= toM }))}
                    onOpen={setOpen}
                  />
                )
              })}
            </section>
          )}

          {result && (
            <div className="grid gap-4 lg:grid-cols-5">
              <section className="card p-4 lg:col-span-3">
                <h2 className="mb-3 text-base font-semibold">Tren bulanan</h2>
                <Charts.TrendChart data={result.trend} from={fromM} to={toM} onMonth={(ym) => update({ from: `${ym}-01`, to: monthEnd(ym) })} />
              </section>
              <section className="card p-4 lg:col-span-2" aria-label="Penerima bintang">
                <h2 className="mb-3 text-base font-semibold">Bintang {period}</h2>
                <Stars members={result.members} narrowed={narrowed} />
              </section>
            </div>
          )}

          {result && (
            <section className="card p-4" aria-label="Leaderboard anggota">
              <h2 className="mb-3 text-base font-semibold">Leaderboard anggota</h2>
              <Leaderboard members={result.members} period={period} selected={memberId} onSelect={showTasksOf} />
            </section>
          )}

          {result && (
            <section ref={tasksRef} className="card scroll-mt-20 p-4 md:scroll-mt-4" aria-label="Task belum Production">
              <h2 className="mb-3 text-base font-semibold">Task belum Production</h2>
              <TaskBoard openIds={result.openTaskIds} rejected={result.rejected} memberId={memberId} onMember={setMemberId} />
            </section>
          )}

          {result && (
            <p className="text-xs text-muted">
              {result.scopeCount} task pada periode menurut field Month/Years project (PR tidak dihitung sebagai task), dihitung dalam {result.computedMs} ms.
            </p>
          )}
        </div>
      )}
      <DrillDown kpi={open} noBonus={noBonus} onClose={() => setOpen(null)} />
    </>
  )
}

import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import type { WorkItem } from '../../db/types'
import { addDaysStr } from '../../domain/time'
import { useKpis } from '../../kpi/useKpis'
import { BurnChart, VelocityChart } from '../components/Charts'
import { FilterBar } from '../components/FilterBar'
import { ItemTable } from '../components/ItemTable'
import { PageHeader } from '../components/Layout'
import { KpiSkeleton } from '../components/States'
import { useFilters } from '../filters'
import { fmtDate, fmtNumber } from '../format'

function useItems(ids: string[]) {
  return useLiveQuery(async () => (ids.length ? (await db.workItems.bulkGet(ids)).filter((x): x is WorkItem => !!x) : []), [ids.join(',')], [])
}

/** Sprint Report: burndown/burnup SP, completion rate, carry-over (FR-15). */
export function SprintPage() {
  const { filters } = useFilters()
  const { result } = useKpis(filters)
  const sprint = result?.sprint ?? null
  const carry = useItems(sprint?.carryOverIds ?? [])
  const creep = useItems(sprint?.scopeCreepIds ?? [])
  const incomplete = useItems(sprint?.incompleteIds ?? [])

  return (
    <>
      <PageHeader
        title="Sprint Report"
        subtitle="Pilih iterasi pada filter. Tanpa pilihan, sprint terakhir yang sudah dimulai ditampilkan."
        actions={
          <button className="btn" onClick={() => window.print()}>
            Ekspor PDF
          </button>
        }
      />
      <FilterBar showDates={false} />
      {!result ? (
        <div className="mt-4">
          <KpiSkeleton />
        </div>
      ) : !sprint ? (
        <p className="card mt-4 p-8 text-center text-sm text-muted">Belum ada iterasi. Pastikan project memakai field bertipe Iteration.</p>
      ) : (
        <div className="mt-4 space-y-4">
          <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              ['Sprint', sprint.iteration.title, `${fmtDate(sprint.iteration.startDate)} – ${fmtDate(addDaysStr(sprint.iteration.endDate, -1))}`],
              ['SP direncanakan', `${fmtNumber(sprint.iteration.plannedSp)} SP`, `${sprint.iteration.plannedItems} item`],
              ['SP selesai', `${fmtNumber(sprint.iteration.doneSp)} SP`, `${sprint.iteration.doneItems} item selesai`],
              [
                'Completion rate',
                sprint.iteration.plannedSp ? `${fmtNumber(Math.round((sprint.iteration.doneSp / sprint.iteration.plannedSp) * 1000) / 10)}%` : '-',
                sprint.iteration.completed ? 'sprint selesai' : 'sprint berjalan',
              ],
              ['Carry-over', `${fmtNumber(sprint.carryOverSp)} SP`, `${sprint.carryOverIds.length} item`],
            ].map(([l, v, s]) => (
              <div key={l} className="card p-4">
                <div className="text-xs font-semibold text-muted uppercase">{l}</div>
                <div className="mt-1 text-lg font-semibold">{v}</div>
                <div className="text-xs text-muted">{s}</div>
              </div>
            ))}
          </section>

          <section className="card p-4">
            <h2 className="text-sm font-semibold">Burndown / Burnup (SP)</h2>
            {sprint.estimated && (
              <p className="text-xs text-warn">Sebagian waktu selesai berasal dari pengamatan sinkronisasi (perkiraan); burndown harian bisa kurang akurat.</p>
            )}
            <BurnChart report={sprint} />
          </section>

          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Velocity per sprint</h2>
            <VelocityChart data={result.velocity} />
          </section>

          {sprint.iteration.completed && (
            <section className="card p-4">
              <h2 className="mb-2 text-sm font-semibold">Carry-over ({carry.length})</h2>
              <ItemTable items={carry} empty="Tidak ada carry-over." />
            </section>
          )}
          <section className="card p-4">
            <h2 className="text-sm font-semibold">Scope creep ({creep.length})</h2>
            <p className="mb-2 text-xs text-muted">Perkiraan: item yang dibuat setelah sprint dimulai.</p>
            <ItemTable items={creep} empty="Tidak ada item tambahan." />
          </section>
          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Item tanpa SP lengkap ({incomplete.length})</h2>
            <ItemTable items={incomplete} showMissing empty="Semua item sprint memiliki SP lengkap." />
          </section>
        </div>
      )}
    </>
  )
}

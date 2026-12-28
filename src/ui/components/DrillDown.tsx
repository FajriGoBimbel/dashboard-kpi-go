import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef } from 'react'
import { db } from '../../db/db'
import type { WorkItem } from '../../db/types'
import { KPI_META, type KpiValue } from '../../domain/kpi'
import { withoutBonus } from '../../domain/storyPoint'
import { downloadCsv, itemsToCsv } from '../../lib/csv'
import { fmtKpi } from '../format'
import { ItemTable } from './ItemTable'

/** Drill-down dari angka KPI ke item penyusun (FR-08). */
export function DrillDown({ kpi, noBonus, onClose }: { kpi: KpiValue | null; noBonus?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const ids = kpi?.itemIds ?? []
  const loaded = useLiveQuery(
    async () => (ids.length ? (await db.workItems.bulkGet(ids)).filter((x): x is WorkItem => !!x) : []),
    [ids.join(',')],
  )
  const items = noBonus ? loaded?.map(withoutBonus) : loaded

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (kpi && !d.open) d.showModal()
    if (!kpi && d.open) d.close()
  }, [kpi])

  const meta = kpi ? KPI_META[kpi.key] : null
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto max-h-[85vh] w-[min(1100px,95vw)] rounded-lg border border-line p-0 backdrop:bg-black/70"
      aria-labelledby="drill-title"
    >
      {kpi && meta && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line p-4">
            <div>
              <h2 id="drill-title" className="text-lg font-semibold">
                {meta.label}: {fmtKpi(kpi.value, kpi.unit)}
              </h2>
              <p className="text-sm text-muted">{meta.description}</p>
              <p className="mt-1 text-xs text-muted">
                {ids.length} item penyusun
                {kpi.excluded ? ` · ${kpi.excluded} item dikecualikan (data kurang)` : ''}
                {kpi.estimated ? ` · ${kpi.estimated} item berbasis waktu perkiraan` : ''}
                {kpi.spIncomplete ? ` · ${kpi.spIncomplete} item SP belum lengkap (tidak dihitung)` : ''}
                {kpi.note ? ` · ${kpi.note}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button className="btn" disabled={!items?.length} onClick={() => items && downloadCsv(`drilldown-${kpi.key}.csv`, itemsToCsv(items))}>
                Ekspor CSV
              </button>
              <button className="btn" onClick={() => ref.current?.close()} aria-label="Tutup">
                Tutup
              </button>
            </div>
          </header>
          <div className="overflow-auto p-2">{items ? <ItemTable items={items} /> : <p className="p-6 text-sm text-muted">Memuat…</p>}</div>
        </div>
      )}
    </dialog>
  )
}

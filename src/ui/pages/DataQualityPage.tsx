import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../../db/db'
import { scopeItems } from '../../domain/kpi'
import { downloadCsv, itemsToCsv } from '../../lib/csv'
import { FilterBar } from '../components/FilterBar'
import { ItemTable } from '../components/ItemTable'
import { PageHeader } from '../components/Layout'
import { useFilters } from '../filters'
import { useTeams } from '../hooks'

/** Daftar "Perlu dilengkapi" (FR-13): item dengan kategori/level/jam kosong atau tidak dikenal. */
export function DataQualityPage() {
  const { filters } = useFilters()
  const teams = useTeams()
  const raw = useLiveQuery(() => db.workItems.where('spStatus').anyOf('incomplete', 'unmapped').toArray(), [], undefined)
  const items = useMemo(() => {
    if (!raw) return undefined
    // Filter non-tanggal; kategori filter diabaikan karena item ini justru belum berkategori.
    const scoped = scopeItems(
      { items: raw, teams, history: [], reviews: [], iterations: [], mappings: [], targets: [], members: [] },
      { ...filters, categories: [] },
    )
    return scoped.sort((a, b) => b.githubUpdatedAt.localeCompare(a.githubUpdatedAt))
  }, [raw, teams, filters])

  const unmapped = items?.filter((i) => i.spStatus === 'unmapped').length ?? 0
  return (
    <>
      <PageHeader
        title="Perlu dilengkapi"
        subtitle="Item dengan kategori atau level kosong/tidak dikenal, atau Bonus tidak valid. SP item ini tidak dihitung sampai dilengkapi di GitHub Projects."
        actions={
          <button className="btn" disabled={!items?.length} onClick={() => items && downloadCsv('perlu-dilengkapi.csv', itemsToCsv(items))}>
            Ekspor CSV
          </button>
        }
      />
      <FilterBar showDates={false} />
      <section className="card mt-4 p-2">
        {items && (
          <p className="px-2 py-1 text-xs text-muted">
            {items.length} item · {unmapped} dengan nilai tidak dikenal (cek ejaan opsi kategori/level di GitHub)
          </p>
        )}
        {items ? <ItemTable items={items} showMissing empty="Semua item sudah lengkap." /> : <p className="p-6 text-sm text-muted">Memuat…</p>}
      </section>
    </>
  )
}

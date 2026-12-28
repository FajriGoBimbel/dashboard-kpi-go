import { useKpis } from '../../kpi/useKpis'
import { downloadCsv, toCsv } from '../../lib/csv'
import { FilterBar } from '../components/FilterBar'
import { PageHeader } from '../components/Layout'
import { KpiSkeleton } from '../components/States'
import { useFilters } from '../filters'
import { fmtHours, fmtNumber } from '../format'

/** Kontribusi anggota tanpa ranking (FR-16): diurutkan alfabetis. */
export function MembersPage() {
  const { filters } = useFilters()
  const { result } = useKpis(filters)
  const rows = result?.members ?? []

  const exportCsv = () =>
    downloadCsv(
      `kontribusi-${filters.from}_${filters.to}.csv`,
      toCsv([
        ['login', 'nama', 'aktif', 'task', 'sp_selesai', 'item_selesai', 'item_sp_belum_lengkap', 'wip', 'review', 'jam_pengerjaan'],
        ...rows.map((r) => [r.login, r.name, r.isActive ? 'ya' : 'tidak', r.tasks, r.spDone, r.itemsDone, r.spIncomplete, r.wip, r.reviews, r.workHours]),
      ]),
    )

  return (
    <>
      <PageHeader
        title="Kontribusi Anggota"
        subtitle="Untuk transparansi dan coaching, bukan penilaian. Urutan alfabetis, tanpa ranking."
        actions={
          <button className="btn" disabled={!rows.length} onClick={exportCsv}>
            Ekspor CSV
          </button>
        }
      />
      <FilterBar />
      <div className="mt-4">
        {!result ? (
          <KpiSkeleton />
        ) : (
          <section className="card overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Anggota</th>
                  <th className="text-right">Task</th>
                  <th className="text-right">SP selesai</th>
                  <th className="text-right">Task selesai</th>
                  {/* <th className="text-right">WIP saat ini</th> */}
                  <th className="text-right">Review PR</th>
                  <th className="text-right" title="Total jam kerja (sesuai jadwal kerja) task periode ini berada di status yang dihitung sebagai jam pengerjaan (Pengaturan > Pemetaan status)">Jam pengerjaan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.memberId}>
                    <td>
                      <div className="flex items-center gap-2">
                        {r.avatarUrl && <img src={r.avatarUrl} alt="" className="h-6 w-6 rounded-full" loading="lazy" referrerPolicy="no-referrer" />}
                        <span className="font-medium">{r.login}</span>
                        {r.name && <span className="text-muted">{r.name}</span>}
                        {!r.isActive && <span className="badge bg-canvas text-muted">nonaktif</span>}
                      </div>
                    </td>
                    <td className="text-right tabular-nums">{r.tasks}</td>
                    <td className="text-right tabular-nums">
                      {fmtNumber(r.spDone)}
                      {r.spIncomplete > 0 && <span className="ml-1 text-xs text-warn">(+{r.spIncomplete} item belum lengkap)</span>}
                    </td>
                    <td className="text-right tabular-nums">{r.itemsDone}</td>
                    {/* <td className="text-right tabular-nums">{r.wip}</td> */}
                    <td className="text-right tabular-nums">{r.reviews}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{fmtHours(r.workHours)}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-muted">
                      Tidak ada aktivitas anggota pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  )
}

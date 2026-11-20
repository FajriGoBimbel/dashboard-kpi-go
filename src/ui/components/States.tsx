import { useSyncProgress } from '../hooks'

export function KpiSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="Memuat KPI">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="card h-28 animate-pulse bg-panel p-4">
          <div className="h-3 w-24 rounded bg-line" />
          <div className="mt-3 h-6 w-20 rounded bg-line" />
        </div>
      ))}
    </div>
  )
}

/** Empty state saat sinkronisasi awal belum menghasilkan data (PRD 3.5). */
export function EmptyState() {
  const p = useSyncProgress()
  const pct = p && p.totalItems ? Math.min(100, Math.round((p.itemsProcessed / p.totalItems) * 100)) : null
  return (
    <div className="card mt-4 p-10 text-center">
      <h2 className="text-lg font-semibold">Belum ada data lokal</h2>
      {p?.state === 'error' ? (
        <p className="mt-2 text-sm text-bad">Sinkronisasi gagal: {p.message}</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">Sinkronisasi awal dari GitHub sedang berjalan. Dashboard akan terisi otomatis.</p>
          {p?.state === 'running' && (
            <div className="mx-auto mt-4 max-w-md">
              <div className="h-2 overflow-hidden rounded bg-line" role="progressbar" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-accent transition-all" style={{ width: `${pct ?? 5}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted">
                {p.projectTitle} · {p.itemsProcessed} dari {p.totalItems || '?'} item
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}

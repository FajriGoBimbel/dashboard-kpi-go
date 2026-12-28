import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { appTimezone } from '../../config/env'
import { db } from '../../db/db'
import type { WorkItem } from '../../db/types'
import { makeIsWork, workHours } from '../../domain/kpi'
import { fmtDateTime, fmtHours } from '../format'

function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 60) return `${m} mnt`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} j ${m % 60} mnt`
  return `${Math.floor(h / 24)} hari ${h % 24} j`
}

/** Detail task: riwayat assign PIC + perubahan status beserta durasinya, dan jam pengerjaan. */
export function TaskTimeline({ item }: { item: WorkItem }) {
  const [now] = useState(() => new Date())
  const data = useLiveQuery(
    async () => ({
      hist: await db.statusHistory.where('workItemId').equals(item.id).sortBy('changedAt'),
      mappings: await db.statusMappings.where('projectId').equals(item.projectId).toArray(),
    }),
    [item.id, item.projectId],
  )
  if (!data) return <p className="text-xs text-muted">Memuat…</p>

  const counts = makeIsWork(data.mappings)
  const isWork = (s: string) => counts(item.projectId, s)
  const hist = data.hist
  const estimated = hist.some((h) => h.source === 'observed')

  type Row = { at: string; text: string; actor?: string | null; until?: string; hours?: number }
  const rows: Row[] = [
    ...(item.assignEvents ?? []).map((e) => ({ at: e.at, text: `${e.kind === 'assigned' ? 'Assign ke' : 'Unassign'} ${e.login}`, actor: e.actor })),
    ...hist.map((h, i) => {
      const until = hist[i + 1]?.changedAt ?? now.toISOString()
      return {
        at: h.changedAt,
        text: `Status ${h.fromStatus ? `${h.fromStatus} → ` : ''}${h.toStatus}`,
        actor: h.actor,
        until,
        // Bagian yang ikut dijumlahkan ke jam pengerjaan (jadwal kerja, PIC saat ini).
        hours: isWork(h.toStatus) ? workHours([h, { toStatus: '', changedAt: until }], isWork, now, item, appTimezone) : 0,
      }
    }),
  ].sort((a, b) => a.at.localeCompare(b.at))

  return (
    <div className="space-y-2 py-1 text-xs">
      <p>
        Jam pengerjaan: <strong className="tabular-nums">{fmtHours(workHours(hist, isWork, now, item, appTimezone))}</strong>
        <span className="ml-1 text-muted">(hanya jam kerja, selama task di-assign ke PIC saat ini)</span>
        {estimated && <span className="ml-1 text-warn">(sebagian waktu perkiraan dari sinkronisasi)</span>}
      </p>
      {rows.length ? (
        <ol className="space-y-1">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span className="whitespace-nowrap text-muted tabular-nums">{fmtDateTime(r.at)}</span>
              <span className={r.hours ? 'font-semibold text-accent-ink' : ''}>{r.text}</span>
              {r.actor && <span className="text-muted">oleh {r.actor}</span>}
              {r.until && <span className="text-muted">· {fmtDuration(new Date(r.until).getTime() - new Date(r.at).getTime())}</span>}
              {!!r.hours && <span className="text-accent-ink">· dihitung {fmtHours(r.hours)}</span>}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted">Belum ada riwayat. Jalankan sinkronisasi untuk mengambil riwayat dari GitHub.</p>
      )}
    </div>
  )
}

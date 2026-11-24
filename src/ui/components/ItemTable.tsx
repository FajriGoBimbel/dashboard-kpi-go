import type { StoryPointMaster, WorkItem } from '../../db/types'
import { LEVEL_LABEL, categoryLabel } from '../../domain/storyPoint'
import { fmtDate, fmtNumber } from '../format'
import { useMaster, useProjects } from '../hooks'

export function SpBreakdown({ item, master }: { item: WorkItem; master: Map<string, StoryPointMaster> }) {
  // PR bukan task: kategori/level/jam ada di issue project, jadi SP tidak berlaku untuk PR.
  if (item.type === 'pull_request') return <span className="text-xs text-muted" title="PR tidak memiliki SP; SP dihitung dari task di project">PR · tanpa SP</span>
  if (item.spStatus !== 'complete') {
    return (
      <span className="badge bg-warn-soft text-warn" title={item.spMissing.join(', ')}>
        {item.spStatus === 'unmapped' ? 'Tidak dikenal' : 'Belum lengkap'}
      </span>
    )
  }
  const row = item.spMasterId ? master.get(item.spMasterId) : undefined
  return (
    <span className="whitespace-nowrap tabular-nums">
      {fmtNumber(item.spBase)} + {fmtNumber(item.estimateHours)} = <strong>{fmtNumber(item.storyPoints)} SP</strong>
      {row && !row.isConfirmed && (
        <span className="badge ml-1 bg-warn-soft text-warn" title="Nilai SP Master masih usulan, perlu konfirmasi">
          nilai usulan
        </span>
      )}
    </span>
  )
}

interface Props {
  items: WorkItem[]
  showMissing?: boolean
  statusOf?: (it: WorkItem) => string
  empty?: string
}

/** Tabel item dengan rincian SP dan tautan GitHub (FR-08, NFR-14). Judul dirender sebagai teks. */
export function ItemTable({ items, showMissing, empty = 'Tidak ada item.' }: Props) {
  const master = useMaster()
  const projects = useProjects()
  const pTitle = new Map(projects.map((p) => [p.id, p.title]))
  if (!items.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Status</th>
            <th>Kategori</th>
            <th>Level</th>
            <th className="text-right">Jam</th>
            <th>SP (master + jam)</th>
            {showMissing && <th>Perlu dilengkapi</th>}
            <th>Selesai</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id}>
              <td className="max-w-md">
                {it.url ? (
                  <a href={it.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-ink hover:underline">
                    {it.title}
                  </a>
                ) : (
                  <span className="font-medium">{it.title}</span>
                )}
                <div className="text-xs text-muted">
                  {pTitle.get(it.projectId) ?? ''} {it.number ? `#${it.number}` : '(draft)'} · {it.type === 'pull_request' ? 'PR' : it.type === 'issue' ? 'Issue' : 'Draft'}
                </div>
              </td>
              <td className="whitespace-nowrap">{it.currentStatus ?? '-'}</td>
              <td className="whitespace-nowrap">{it.taskCategory ? categoryLabel(it.taskCategory) : <span className="text-muted">{it.rawCategory ?? '-'}</span>}</td>
              <td>{it.level ? LEVEL_LABEL[it.level] : <span className="text-muted">{it.rawLevel ?? '-'}</span>}</td>
              <td className="text-right tabular-nums">{fmtNumber(it.estimateHours)}</td>
              <td>
                <SpBreakdown item={it} master={master} />
              </td>
              {showMissing && <td className="text-xs text-bad">{it.type === 'pull_request' ? '' : it.spMissing.join(', ')}</td>}
              <td className="whitespace-nowrap text-xs text-muted">{fmtDate(it.closedAt ?? it.mergedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

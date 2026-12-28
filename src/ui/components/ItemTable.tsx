import { Fragment, useState } from 'react'
import { appTimezone } from '../../config/env'
import type { StoryPointMaster, WorkItem } from '../../db/types'
import { targetGap, type ItemDerived } from '../../domain/kpi'
import { LEVEL_LABEL, categoryLabel } from '../../domain/storyPoint'
import { localDate } from '../../domain/time'
import { fmtDate, fmtHours, fmtNumber } from '../format'
import { useDerived, useMaster, useProjects } from '../hooks'
import { TaskTimeline } from './TaskTimeline'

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
      {fmtNumber(item.spBase)} + {fmtNumber(item.bonus ?? 0)} = <strong>{fmtNumber(item.storyPoints)} SP</strong>
      {row && !row.isConfirmed && (
        <span className="badge ml-1 bg-warn-soft text-warn" title="Nilai SP Master masih usulan, perlu konfirmasi">
          nilai usulan
        </span>
      )}
    </span>
  )
}

/** Naik prod/hari ini dibanding Target Date: merah = lewat, hijau = lebih cepat, abu = tepat pada target. */
export function TargetBadge({ item, derived, today }: { item: WorkItem; derived: ItemDerived | undefined; today: string }) {
  const gap = derived && targetGap(item, derived, today, appTimezone)
  if (!gap) return <span className="text-muted">-</span>
  const { days, done } = gap
  if (days > 0) return <span className="badge bg-bad-soft text-bad">Lewat {days} hari</span>
  if (!done) return <span className="text-muted">{days === 0 ? 'Target hari ini' : `Sisa ${-days} hari`}</span>
  if (days < 0) return <span className="badge bg-good-soft text-good">Lebih cepat {-days} hari</span>
  return <span className="badge bg-raised text-muted">Tepat target</span>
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
  const [openId, setOpenId] = useState<string | null>(null)
  const [now] = useState(() => new Date())
  const derived = useDerived(items, now)
  const today = localDate(now, appTimezone)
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
            {/* <th className="text-right">Estimasi (jam)</th> */}
            <th className="text-right" title="Total jam kerja (sesuai jadwal kerja) task berada di status yang dihitung sebagai jam pengerjaan (Pengaturan > Pemetaan status)">Jam pengerjaan</th>
            <th>SP (master + bonus)</th>
            <th>Alasan bonus</th>
            {showMissing && <th>Perlu dilengkapi</th>}
            <th>Target selesai</th>
            <th title="Saat task masuk status bertanda selesai (Pengaturan > Pemetaan status); bila tidak pernah, tanggal naik prod">Selesai</th>
            <th>Naik prod</th>
            <th title="Tanggal naik prod dibanding target; task yang belum naik prod dibanding hari ini">Ketepatan</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <Fragment key={it.id}>
            <tr>
              <td className="max-w-md">
                {it.url ? (
                  <a href={it.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-ink hover:underline">
                    {it.title}
                  </a>
                ) : (
                  <span className="font-medium">{it.title}</span>
                )}
                <div className="text-xs text-muted">
                  {pTitle.get(it.projectId) ?? ''} {it.number ? `#${it.number}` : '(draft)'} · {it.type === 'pull_request' ? 'PR' : it.type === 'issue' ? 'Issue' : 'Draft'} ·{' '}
                  <button className="text-accent-ink hover:underline" aria-expanded={openId === it.id} onClick={() => setOpenId(openId === it.id ? null : it.id)}>
                    {openId === it.id ? 'Tutup riwayat' : 'Riwayat'}
                  </button>
                </div>
              </td>
              <td className="whitespace-nowrap">{it.currentStatus ?? '-'}</td>
              <td className="whitespace-nowrap">{it.taskCategory ? categoryLabel(it.taskCategory) : <span className="text-muted">{it.rawCategory ?? '-'}</span>}</td>
              <td>{it.level ? LEVEL_LABEL[it.level] : <span className="text-muted">{it.rawLevel ?? '-'}</span>}</td>
              {/* <td className="text-right tabular-nums">{fmtNumber(it.estimateHours)}</td> */}
              <td className="text-right whitespace-nowrap tabular-nums">{fmtHours(derived.get(it.id)?.workHours)}</td>
              <td>
                <SpBreakdown item={it} master={master} />
              </td>
              <td className="max-w-48 text-xs text-muted">{it.bonusReason ?? '-'}</td>
              {showMissing && <td className="text-xs text-bad">{it.type === 'pull_request' ? '' : it.spMissing.join(', ')}</td>}
              <td className="whitespace-nowrap text-xs text-muted">{fmtDate(it.dueDate)}</td>
              <td className="whitespace-nowrap text-xs text-muted">{fmtDate(derived.get(it.id)?.finishedAt)}</td>
              <td className="whitespace-nowrap text-xs text-muted">{fmtDate(derived.get(it.id)?.prodAt)}</td>
              <td className="whitespace-nowrap text-xs">
                <TargetBadge item={it} derived={derived.get(it.id)} today={today} />
              </td>
            </tr>
            {openId === it.id && (
              <tr>
                <td colSpan={showMissing ? 12 : 11}>
                  <TaskTimeline item={it} />
                </td>
              </tr>
            )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

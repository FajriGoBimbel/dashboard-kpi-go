import { Fragment, useState } from 'react'
import { appTimezone } from '../../config/env'
import type { WorkItem } from '../../db/types'
import { targetGap, type ItemDerived } from '../../domain/kpi'
import { localDate } from '../../domain/time'
import { fmtDate } from '../format'
import { useDerived, useItems, useMembers } from '../hooks'
import { Icon } from './Icon'
import { TargetBadge } from './ItemTable'
import { TaskTimeline } from './TaskTimeline'

function useLogins() {
  const members = useMembers()
  return new Map(members.map((m) => [m.id, m.login]))
}

const byDue = (a: WorkItem, b: WorkItem) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || (a.number ?? 0) - (b.number ?? 0)

function TaskCell({ it, open, onToggle }: { it: WorkItem; open: boolean; onToggle: () => void }) {
  return (
    <td className="min-w-56">
      {it.url ? (
        <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
          {it.title}
        </a>
      ) : (
        it.title
      )}
      <div className="text-xs text-muted">
        {it.number ? `#${it.number}` : '(draft)'} ·{' '}
        <button className="text-accent-ink hover:underline" aria-expanded={open} onClick={onToggle}>
          {open ? 'Tutup riwayat' : 'Riwayat'}
        </button>
      </div>
    </td>
  )
}

/** Tabel task, urut Target Date terdekat. `rejectedAt` diisi untuk daftar Rejected. */
function TaskTable({ items, today, derived, rejectedAt }: { items: WorkItem[]; today: string; derived: Map<string, ItemDerived>; rejectedAt?: Map<string, string> }) {
  const login = useLogins()
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <table className="table">
      <thead className="sticky top-0 z-10 bg-panel">
        <tr>
          <th>Task</th>
          <th>Assignee</th>
          <th>Status</th>
          <th>{rejectedAt ? 'Selesai (Rejected)' : 'Target'}</th>
          {!rejectedAt && <th>Ketepatan</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((it) => {
          return (
            <Fragment key={it.id}>
            <tr className="hover:bg-raised/60">
              <TaskCell it={it} open={openId === it.id} onToggle={() => setOpenId(openId === it.id ? null : it.id)} />
              <td className="text-xs">{it.assigneeIds.map((a) => login.get(a) ?? a).join(', ') || '-'}</td>
              <td className="text-xs whitespace-nowrap">{it.currentStatus ?? '-'}</td>
              {rejectedAt ? (
                <td className="text-xs whitespace-nowrap">{fmtDate(rejectedAt.get(it.id))}</td>
              ) : (
                <>
                  <td className="text-xs whitespace-nowrap">{fmtDate(it.dueDate)}</td>
                  <td className="text-xs whitespace-nowrap">
                    <TargetBadge item={it} derived={derived.get(it.id)} today={today} />
                  </td>
                </>
              )}
            </tr>
            {openId === it.id && (
              <tr>
                <td colSpan={rejectedAt ? 4 : 5}>
                  <TaskTimeline item={it} />
                </td>
              </tr>
            )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

/** Daftar task yang belum Production (belum Done), urut Target Date terdekat. */
export function OpenTasks({ ids }: { ids: string[] }) {
  const items = useItems(ids)
  const [now] = useState(() => new Date())
  const derived = useDerived(items, now)
  return <TaskTable items={[...items].sort(byDue)} today={localDate(now, appTimezone)} derived={derived} />
}

type View = 'all' | 'overdue' | 'week' | 'nodate' | 'rejected'

/**
 * Task belum Production + task Rejected, dengan tampilan cepat, pencarian, dan filter anggota.
 * Rejected dianggap selesai pada tanggal status berubah, tidak dihitung di KPI.
 */
export function TaskBoard({
  openIds,
  rejected,
  memberId,
  onMember,
}: {
  openIds: string[]
  rejected: { id: string; rejectedAt: string }[]
  memberId: string | null
  onMember: (id: string | null) => void
}) {
  const open = useItems(openIds)
  const rejectedItems = useItems(rejected.map((x) => x.id))
  const login = useLogins()
  const [view, setView] = useState<View>('all')
  const [q, setQ] = useState('')
  const [now] = useState(() => new Date())
  const today = localDate(now, appTimezone)
  const derived = useDerived(open, now)

  const needle = q.trim().toLowerCase()
  const match = (it: WorkItem) =>
    (!memberId || it.assigneeIds.includes(memberId)) &&
    (!needle || `${it.title} #${it.number ?? ''} ${it.currentStatus ?? ''} ${it.assigneeIds.map((a) => login.get(a) ?? '').join(' ')}`.toLowerCase().includes(needle))
  const gapOf = (it: WorkItem) => {
    const d = derived.get(it.id)
    return d ? targetGap(it, d, today, appTimezone) : null
  }
  const IN_VIEW: Record<Exclude<View, 'rejected'>, (it: WorkItem) => boolean> = {
    all: () => true,
    overdue: (it) => (gapOf(it)?.days ?? 0) > 0,
    week: (it) => {
      const g = gapOf(it)
      return !!g && !g.done && g.days <= 0 && g.days >= -7
    },
    nodate: (it) => !it.dueDate,
  }
  const openMatch = open.filter(match).sort(byDue)
  const rejectedMatch = rejectedItems.filter(match)
  const views: { key: View; label: string; n: number }[] = [
    { key: 'all', label: 'Semua', n: openMatch.length },
    { key: 'overdue', label: 'Lewat target', n: openMatch.filter(IN_VIEW.overdue).length },
    { key: 'week', label: '7 hari ke depan', n: openMatch.filter(IN_VIEW.week).length },
    { key: 'nodate', label: 'Tanpa target', n: openMatch.filter(IN_VIEW.nodate).length },
    { key: 'rejected', label: 'Rejected', n: rejectedMatch.length },
  ]
  const items = view === 'rejected' ? rejectedMatch : openMatch.filter(IN_VIEW[view])
  const people = [...new Set([...open, ...rejectedItems].flatMap((it) => it.assigneeIds))].sort((a, b) => (login.get(a) ?? a).localeCompare(login.get(b) ?? b))
  // Anggota terpilih tetap ada di daftar walau tidak punya task pada periode lain.
  if (memberId && !people.includes(memberId)) people.push(memberId)

  return (
    <>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <div className="segmented flex-wrap" role="group" aria-label="Tampilan task">
          {views.map((v) => (
            <button key={v.key} aria-pressed={view === v.key} onClick={() => setView(v.key)}>
              {v.label} <span className="tabular-nums">{v.n}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2 max-sm:w-full">
          <select className="input max-sm:flex-1" aria-label="Anggota" value={memberId ?? ''} onChange={(e) => onMember(e.target.value || null)}>
            <option value="">Semua anggota</option>
            {people.map((id) => (
              <option key={id} value={id}>
                {login.get(id) ?? id}
              </option>
            ))}
          </select>
          <label className="relative max-sm:w-full">
            <Icon name="search" className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted" />
            <input type="search" className="input w-full pl-8 sm:w-56" placeholder="Cari judul, nomor, status" aria-label="Cari task" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
      </div>
      {view === 'rejected' && <p className="mb-2 text-xs text-muted">Dianggap selesai pada tanggal status berubah ke Rejected, tidak dihitung di KPI.</p>}
      {items.length ? (
        <div className="max-h-[30rem] overflow-auto print:max-h-none print:overflow-visible">
          <TaskTable items={items} today={today} derived={derived} rejectedAt={view === 'rejected' ? new Map(rejected.map((r) => [r.id, r.rejectedAt])) : undefined} />
        </div>
      ) : (
        <div className="py-8 text-center text-sm text-muted">
          {needle || memberId ? (
            <>
              Tidak ada task yang cocok.{' '}
              <button
                className="text-accent-ink hover:underline"
                onClick={() => {
                  setQ('')
                  onMember(null)
                }}
              >
                Hapus pencarian dan anggota
              </button>
            </>
          ) : view === 'all' ? (
            'Semua task pada periode ini sudah Production.'
          ) : (
            'Tidak ada task pada tampilan ini.'
          )}
        </div>
      )}
    </>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { MemberContribution } from '../../domain/kpi'
import { buildLeaderboard, STAR_MIN_SP, type LeaderRow, starAwards } from '../../domain/leaderboard'
import { fmtHours, fmtNumber } from '../format'
import { Avatar } from './Avatar'
import { OpenTasks } from './OpenTasks'

const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`)
const TOP = 10

type SortKey = 'rank' | 'workHours' | 'itemsDone' | 'completion' | 'onTime' | 'open' | 'overdueOpen'
const openCount = (r: LeaderRow) => r.tasks - r.itemsDone
const SORT_VALUE: Record<SortKey, (r: LeaderRow) => number> = {
  rank: (r) => -r.rank,
  workHours: (r) => r.workHours,
  itemsDone: (r) => r.itemsDone,
  completion: (r) => r.completion ?? -1,
  onTime: (r) => r.onTime ?? -1,
  open: openCount,
  overdueOpen: (r) => r.overdueOpen,
}

/** Leaderboard anggota pada periode: bilah SP terhadap batas bintang, bisa diurutkan, klik untuk melihat task. */
export function Leaderboard({
  members,
  period,
  selected,
  onSelect,
}: {
  members: MemberContribution[]
  period: string
  /** Anggota yang task belum Production-nya sedang ditampilkan. */
  selected: string | null
  onSelect: (memberId: string | null) => void
}) {
  const rows = buildLeaderboard(members)
  const starred = new Set(starAwards(rows).map((s) => s.memberId))
  const [overdueOf, setOverdueOf] = useState<MemberContribution | null>(null)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'rank', desc: true })
  const [all, setAll] = useState(false)

  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">Belum ada task anggota pada periode ini.</p>

  const scale = Math.max(rows[0].spDone, STAR_MIN_SP) * 1.04
  const value = SORT_VALUE[sort.key]
  const sorted = [...rows].sort((a, b) => (sort.desc ? value(b) - value(a) : value(a) - value(b)) || a.rank - b.rank)
  const shown = all ? sorted : sorted.slice(0, TOP)

  const th = (key: SortKey, label: string, className = 'text-right') => (
    <th className={className} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button
        className={`whitespace-nowrap hover:text-ink ${sort.key === key ? 'font-semibold text-ink' : ''}`}
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
        title={`Urutkan menurut ${label}`}
      >
        {sort.key === key && <span aria-hidden="true">{sort.desc ? '↓ ' : '↑ '}</span>}
        {label}
      </button>
    </th>
  )

  return (
    <>
      <div className="overflow-x-auto">
        <table className="table leaderboard">
          <thead>
            <tr>
              <th className="w-8">#</th>
              <th>Anggota</th>
              {th('rank', `SP selesai (garis: ${STAR_MIN_SP} SP)`, 'w-[34%]')}
              {th('workHours', 'Jam pengerjaan')}
              {th('itemsDone', 'Production / Task')}
              {th('completion', 'Penyelesaian')}
              {th('onTime', 'Tepat waktu')}
              {th('open', 'Belum Production')}
              {th('overdueOpen', 'Lewat target')}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const star = starred.has(r.memberId)
              const gap = Math.round((r.spDone - STAR_MIN_SP) * 100) / 100
              const isSelected = selected === r.memberId
              return (
                <tr key={r.memberId} className={isSelected ? 'bg-accent-soft' : 'hover:bg-raised/60'}>
                  <td className="text-lg font-semibold tabular-nums">{r.rank}</td>
                  <td className="whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <Avatar login={r.login} url={r.avatarUrl} />
                      <div>
                        <div className="font-medium">
                          {r.login}
                          {star && (
                            <span className="ml-1 text-warn" role="img" aria-label="mendapat bintang" title="Mendapat bintang">
                              ★
                            </span>
                          )}
                        </div>
                        {r.name && <div className="text-xs text-muted">{r.name}</div>}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="flex min-w-60 items-baseline justify-between gap-3 print:min-w-0">
                      <span className="whitespace-nowrap">
                        <strong className="text-base tabular-nums">{fmtNumber(r.spDone)}</strong> <span className="text-xs text-muted">SP</span>
                        {r.spIncomplete > 0 && (
                          <span className="ml-2 text-xs text-warn" title="Task Production tanpa kategori/level/jam lengkap, SP-nya tidak dihitung">
                            +{r.spIncomplete} tanpa SP
                          </span>
                        )}
                      </span>
                      <span className="text-xs whitespace-nowrap text-muted">{star ? 'dapat bintang' : gap < 0 ? `kurang ${fmtNumber(-gap)} SP` : 'di luar 2 teratas'}</span>
                    </div>
                    <div className="relative mt-1.5 h-2 rounded-sm bg-raised" aria-hidden="true">
                      <div className={`h-full rounded-sm ${gap >= 0 ? 'bg-meter' : 'bg-field'}`} style={{ width: `${(r.spDone / scale) * 100}%` }} />
                      <div className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(STAR_MIN_SP / scale) * 100}%` }} />
                    </div>
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums">{fmtHours(r.workHours)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">
                    <strong>{r.itemsDone}</strong> / {r.tasks}
                  </td>
                  <td className="text-right tabular-nums">{pct(r.completion)}</td>
                  <td className="text-right tabular-nums" title={`${r.doneOnTime} dari ${r.doneWithDue} task Production ber-Target Date naik prod sebelum atau pada target`}>
                    {pct(r.onTime)}
                  </td>
                  <td className="text-right tabular-nums">
                    {openCount(r) ? (
                      <button
                        className="num-link"
                        aria-pressed={isSelected}
                        onClick={() => onSelect(isSelected ? null : r.memberId)}
                        title={isSelected ? 'Tampilkan lagi task semua anggota' : `Lihat ${openCount(r)} task ${r.login} yang belum Production`}
                      >
                        {openCount(r)}
                      </button>
                    ) : (
                      <span className="text-muted">0</span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">
                    {r.overdueOpen ? (
                      <button className="num-link text-bad" onClick={() => setOverdueOf(r)} title={`Lihat ${r.overdueOpen} task ${r.login} yang lewat target`}>
                        {r.overdueOpen}
                      </button>
                    ) : (
                      <span className="text-muted">0</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-xs text-muted">
        <p className="max-w-[80ch]">
          Peringkat menurut SP selesai, lalu jumlah task Production; jam pengerjaan tidak memengaruhi peringkat. Satu task dengan beberapa assignee dihitung penuh untuk tiap assignee.
        </p>
        {rows.length > TOP && (
          <button className="text-sm text-accent-ink hover:underline" onClick={() => setAll(!all)}>
            {all ? `Tampilkan ${TOP} saja` : `Tampilkan semua (${rows.length})`}
          </button>
        )}
      </div>
      <OverdueDialog member={overdueOf} period={period} onClose={() => setOverdueOf(null)} />
    </>
  )
}

/** Daftar task anggota yang belum Production dan sudah lewat Target Date. */
function OverdueDialog({ member, period, onClose }: { member: MemberContribution | null; period: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (member && !d.open) d.showModal()
    if (!member && d.open) d.close()
  }, [member])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto max-h-[85vh] w-[min(900px,95vw)] rounded-lg border border-line p-0 backdrop:bg-black/70"
      aria-labelledby="overdue-title"
    >
      {member && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line p-4">
            <div>
              <h2 id="overdue-title" className="text-lg font-semibold">
                Task lewat target: {member.login} ({member.overdueOpen})
              </h2>
              <p className="text-sm text-muted">Task periode {period} yang belum Production dan Target Date-nya sudah lewat.</p>
            </div>
            <button className="btn shrink-0" onClick={() => ref.current?.close()} aria-label="Tutup">
              Tutup
            </button>
          </header>
          <div className="overflow-auto p-2">
            <OpenTasks ids={member.overdueOpenIds} />
          </div>
        </div>
      )}
    </dialog>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { MemberContribution } from '../../domain/kpi'
import { buildLeaderboard, MIN_SAMPLE, starAwards } from '../../domain/leaderboard'
import { fmtNumber } from '../format'
import { OpenTasks } from './OpenTasks'

const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`)

/** Leaderboard anggota pada periode + catatan siapa yang layak diberi bintang. */
export function Leaderboard({ members, period }: { members: MemberContribution[]; period: string }) {
  const rows = buildLeaderboard(members)
  const stars = starAwards(rows)
  const starred = new Set(stars.map((s) => s.memberId))
  const [overdueOf, setOverdueOf] = useState<MemberContribution | null>(null)

  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">Belum ada task anggota pada periode ini.</p>
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="overflow-x-auto lg:col-span-2">
        <table className="table">
          <thead>
            <tr>
              <th className="w-10">#</th>
              <th>Anggota</th>
              <th className="text-right">SP selesai</th>
              <th className="text-right">Production / Task</th>
              <th className="text-right">Penyelesaian</th>
              <th className="text-right">Tepat waktu</th>
              <th className="text-right">Lewat target</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.memberId}>
                <td className="tabular-nums font-semibold">{r.rank}</td>
                <td className="whitespace-nowrap">
                  {r.login}
                  {starred.has(r.memberId) && (
                    <span className="ml-1 text-warn" title="Layak diberi bintang" aria-label="bintang">
                      ★
                    </span>
                  )}
                  {r.name && <div className="text-xs text-muted">{r.name}</div>}
                </td>
                <td className="text-right tabular-nums font-semibold">
                  {fmtNumber(r.spDone)}
                  {r.spIncomplete > 0 && (
                    <div className="text-xs font-normal text-warn" title="Task Production tanpa kategori/level/jam lengkap, SP-nya tidak dihitung">
                      +{r.spIncomplete} tanpa SP
                    </div>
                  )}
                </td>
                <td className="text-right tabular-nums">
                  {r.itemsDone} / {r.tasks}
                </td>
                <td className="text-right tabular-nums">{pct(r.completion)}</td>
                <td className="text-right tabular-nums" title={`${r.doneOnTime} dari ${r.doneWithDue} task ber-Target Date`}>
                  {pct(r.onTime)}
                </td>
                <td className="text-right tabular-nums">
                  {r.overdueOpen ? (
                    <button
                      className="font-semibold text-bad underline decoration-dotted underline-offset-2 hover:decoration-solid"
                      onClick={() => setOverdueOf(r)}
                      title={`Lihat ${r.overdueOpen} task ${r.login} yang lewat target`}
                    >
                      {r.overdueOpen}
                    </button>
                  ) : (
                    <span className="text-muted">0</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">
          Ranking berdasarkan SP selesai (task Production pada periode), lalu jumlah task Production, lalu % penyelesaian. Satu task dengan beberapa assignee dihitung
          penuh untuk tiap assignee.
        </p>
      </div>

      <OverdueDialog member={overdueOf} period={period} onClose={() => setOverdueOf(null)} />

      <aside className="rounded-md border border-line bg-canvas p-3" aria-label="Catatan bintang">
        <h3 className="text-sm font-semibold">★ Layak diberi bintang — {period}</h3>
        {stars.length ? (
          <ul className="mt-2 space-y-3">
            {stars.map((s) => (
              <li key={s.memberId}>
                <p className="font-medium">
                  <span className="text-warn">★</span> {s.login}
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">
                  {s.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">Belum ada task Production pada periode ini.</p>
        )}
        <p className="mt-3 text-xs text-muted">
          Kategori % penyelesaian dan tepat waktu hanya untuk anggota dengan minimal {MIN_SAMPLE} task, agar adil. Ini catatan pendukung, bukan penilaian
          akhir; tetap cek konteks (task besar, bantuan ke anggota lain, cuti).
        </p>
      </aside>
    </div>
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

import type { MemberContribution } from '../../domain/kpi'
import { buildLeaderboard, STAR_MIN_SP, STAR_SLOTS, starAwards, starCandidates } from '../../domain/leaderboard'
import { fmtNumber } from '../format'
import { Avatar } from './Avatar'

/** Penerima bintang periode ini beserta alasannya; slot kosong menunjukkan kandidat terdekat. */
export function Stars({ members, narrowed }: { members: MemberContribution[]; narrowed: boolean }) {
  const rows = buildLeaderboard(members)
  const stars = starAwards(rows)
  const candidates = starCandidates(rows, stars)
  const avatar = new Map(members.map((m) => [m.memberId, m.avatarUrl]))
  const empty = Math.max(0, STAR_SLOTS - stars.length)

  return (
    <>
      <ul className="space-y-3">
        {stars.map((s) => (
          <li key={s.memberId} className="star-card rounded-md bg-accent p-4 text-on-accent">
            <div className="flex items-center gap-3">
              <Avatar login={s.login} url={avatar.get(s.memberId) ?? null} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{s.login}</div>
                <div className="text-sm tabular-nums">{fmtNumber(s.spDone)} SP</div>
              </div>
              <span className="text-4xl leading-none" role="img" aria-label={`Bintang peringkat ${s.rank}`}>
                ★
              </span>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {s.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </li>
        ))}
        {Array.from({ length: empty }, (_, i) => {
          const c = candidates[i]
          return (
            <li key={`kosong-${i}`} className="rounded-md border border-dashed border-field p-4">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">Belum ada penerima</div>
                  <p className="mt-0.5 text-sm text-muted">
                    {c ? (
                      <>
                        Terdekat <strong className="text-ink">{c.login}</strong> dengan {fmtNumber(c.spDone)} SP, kurang {fmtNumber(c.missing)} SP.
                      </>
                    ) : (
                      `Belum ada anggota lain yang mengumpulkan SP.`
                    )}
                  </p>
                </div>
                <span className="text-3xl leading-none text-field" aria-hidden="true">
                  ☆
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-muted">
        {STAR_SLOTS} peringkat teratas poin tertinggi, minimal {STAR_MIN_SP} SP selesai pada periode.
        {narrowed && ' Filter sedang aktif, jadi bintang dihitung hanya dari data yang tampil.'}
      </p>
    </>
  )
}

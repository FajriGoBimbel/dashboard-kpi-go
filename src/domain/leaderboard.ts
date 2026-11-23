import type { MemberContribution } from './kpi'

/** Minimal sampel agar persentase (penyelesaian / tepat waktu) layak dibandingkan. */
export const MIN_SAMPLE = 5

export interface LeaderRow extends MemberContribution {
  rank: number
  /** Task Production / task periode (0..1). */
  completion: number | null
  /** Task selesai tepat waktu / task selesai ber-Target Date (0..1). */
  onTime: number | null
}

export interface StarAward {
  memberId: string
  login: string
  reasons: string[]
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/**
 * Ranking: SP selesai (beban × kompleksitas) → jumlah task Production → % penyelesaian → login.
 * Anggota tanpa task pada periode tidak diranking.
 */
export function buildLeaderboard(members: MemberContribution[]): LeaderRow[] {
  const rows = members
    .filter((m) => m.tasks > 0)
    .map((m) => ({
      ...m,
      rank: 0,
      completion: m.tasks ? m.itemsDone / m.tasks : null,
      onTime: m.doneWithDue ? m.doneOnTime / m.doneWithDue : null,
    }))
    .sort((a, b) => b.spDone - a.spDone || b.itemsDone - a.itemsDone || (b.completion ?? 0) - (a.completion ?? 0) || a.login.localeCompare(b.login))
  rows.forEach((r, i) => {
    const prev = rows[i - 1]
    r.rank = prev && prev.spDone === r.spDone && prev.itemsDone === r.itemsDone ? prev.rank : i + 1
  })
  return rows
}

/** Pemenang kategori (bisa lebih dari satu bila seri). */
function winners<T extends LeaderRow>(rows: T[], value: (r: T) => number | null): T[] {
  const vals = rows.map(value).filter((v): v is number => v !== null && v > 0)
  if (!vals.length) return []
  const best = Math.max(...vals)
  return rows.filter((r) => value(r) === best)
}

/** Siapa yang layak diberi bintang pada periode ini, beserta alasannya. */
export function starAwards(rows: LeaderRow[]): StarAward[] {
  const awards = new Map<string, StarAward>()
  const give = (r: LeaderRow, reason: string) => {
    const a = awards.get(r.memberId) ?? { memberId: r.memberId, login: r.login, reasons: [] }
    a.reasons.push(reason)
    awards.set(r.memberId, a)
  }
  const teamSp = rows.reduce((s, r) => s + r.spDone, 0)

  for (const r of winners(rows, (x) => x.spDone)) {
    give(r, `Kontribusi SP tertinggi: ${fmt(r.spDone)} SP selesai (${pct(r.spDone / teamSp)} dari total SP tim) dari ${r.itemsDone} task Production.`)
  }
  for (const r of winners(rows.filter((x) => x.tasks >= MIN_SAMPLE), (x) => x.completion)) {
    give(r, `Penyelesaian tertinggi: ${r.itemsDone} dari ${r.tasks} task sudah Production (${pct(r.completion!)}).`)
  }
  for (const r of winners(rows.filter((x) => x.doneWithDue >= MIN_SAMPLE), (x) => x.onTime)) {
    give(r, `Paling tepat waktu: ${r.doneOnTime} dari ${r.doneWithDue} task selesai sebelum/pada Target Date (${pct(r.onTime!)}).`)
  }
  // Urut sesuai ranking.
  const order = new Map(rows.map((r, i) => [r.memberId, i]))
  return [...awards.values()].sort((a, b) => order.get(a.memberId)! - order.get(b.memberId)!)
}

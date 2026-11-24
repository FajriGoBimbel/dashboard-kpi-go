import type { MemberContribution } from './kpi'

/** Bintang: 2 peringkat teratas poin tertinggi, dengan minimal 145 SP selesai pada periode. */
export const STAR_SLOTS = 2
export const STAR_MIN_SP = 145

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
  rank: number
  spDone: number
  reasons: string[]
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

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

/**
 * Siapa yang mendapat bintang pada periode ini, beserta alasannya. Peringkat seri penuh
 * (SP dan jumlah task Production sama) sama-sama mendapat bintang.
 */
export function starAwards(rows: LeaderRow[]): StarAward[] {
  const totalSp = rows.reduce((s, r) => s + r.spDone, 0)
  return rows
    .filter((r) => r.rank <= STAR_SLOTS && r.spDone >= STAR_MIN_SP)
    .map((r) => {
      const reasons = [
        `Peringkat ${r.rank} poin tertinggi: ${fmt(r.spDone)} SP dari ${r.itemsDone} task Production (${pct(r.spDone / totalSp)} dari total SP anggota).`,
        r.spDone > STAR_MIN_SP ? `Melewati batas minimal ${STAR_MIN_SP} SP, lebih ${fmt(r.spDone - STAR_MIN_SP)} SP.` : `Tepat mencapai batas minimal ${STAR_MIN_SP} SP.`,
      ]
      return { memberId: r.memberId, login: r.login, rank: r.rank, spDone: r.spDone, reasons }
    })
}

/** Anggota terdekat yang belum mencapai batas SP, untuk slot bintang yang masih kosong. */
export function starCandidates(rows: LeaderRow[], stars: StarAward[]): { login: string; spDone: number; missing: number }[] {
  return rows
    .filter((r) => r.spDone > 0 && r.spDone < STAR_MIN_SP)
    .slice(0, Math.max(0, STAR_SLOTS - stars.length))
    .map((r) => ({ login: r.login, spDone: r.spDone, missing: Math.round((STAR_MIN_SP - r.spDone) * 100) / 100 }))
}

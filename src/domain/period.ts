/** Periode task dari field project Month + Years (cara tim memfilter: `month:Oktober years:2026`). */

const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, january: 1,
  februari: 2, feb: 2, february: 2, pebruari: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11, nop: 11,
  desember: 12, des: 12, dec: 12, december: 12,
}

export function parseMonth(raw: string | null | undefined): number | null {
  if (!raw) return null
  const s = raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s)
    return n >= 1 && n <= 12 ? n : null
  }
  return MONTHS[s] ?? MONTHS[s.split(' ')[0]] ?? null
}

/** "Oktober" + "2026" -> "2026-10". Null bila salah satu kosong/tidak dikenal. */
export function periodMonthOf(month: string | null | undefined, year: string | null | undefined): string | null {
  const m = parseMonth(month)
  const y = year?.match(/\b(\d{4})\b/)?.[1]
  return m && y ? `${y}-${String(m).padStart(2, '0')}` : null
}

const LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/** "2026-10" -> "Oktober 2026" */
export const monthLabel = (ym: string) => `${LABELS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

/** Tambah n bulan ke 'YYYY-MM'. */
export function addMonths(ym: string, n: number): string {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/** Hari terakhir bulan 'YYYY-MM' sebagai 'YYYY-MM-DD'. */
export function monthEnd(ym: string): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0))
  return d.toISOString().slice(0, 10)
}

export const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7))

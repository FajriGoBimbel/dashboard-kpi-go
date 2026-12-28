import { TZDate } from '@date-fns/tz'

/** Utilitas tanggal berbasis zona waktu aplikasi (VITE_APP_TIMEZONE). */

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function dateFmt(tz: string) {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    fmtCache.set(tz, f)
  }
  return f
}

/** ISO instant -> YYYY-MM-DD di zona waktu tz. */
export function localDate(iso: string | Date, tz: string): string {
  return dateFmt(tz).format(typeof iso === 'string' ? new Date(iso) : iso)
}

/** YYYY-MM-DD (lokal tz) -> ISO UTC awal hari tersebut. */
export function dayStartIso(date: string, tz: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(new TZDate(y, m - 1, d, tz).getTime()).toISOString()
}

export function addDaysStr(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function diffDaysStr(a: string, b: string): number {
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400_000)
}

/** Senin dari minggu yang memuat tanggal (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7
  return addDaysStr(date, -dow)
}

export function hoursBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 3600_000
}

/**
 * Jadwal kerja (jam lokal, istirahat sudah dikeluarkan), indeks = hari 0 Minggu .. 6 Sabtu.
 * shortcut: tetap di kode dan hari libur nasional tetap dihitung, pindahkan ke Pengaturan bila jadwal sering berubah.
 */
const WEEKDAY: [number, number][] = [[9, 12], [13, 17]]
const WORK_SCHEDULE: [number, number][][] = [[], WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, [[9, 11.5], [13.5, 17]], [[9, 12], [13, 16]]]

const shiftCache = new Map<string, [number, number][]>()
function shiftsOf(date: string, tz: string): [number, number][] {
  const key = `${tz}:${date}`
  let s = shiftCache.get(key)
  if (!s) {
    const day = new Date(dayStartIso(date, tz)).getTime()
    s = WORK_SCHEDULE[new Date(`${date}T00:00:00Z`).getUTCDay()].map(([from, to]) => [day + from * 3600_000, day + to * 3600_000])
    shiftCache.set(key, s)
  }
  return s
}

/** Lama waktu (ms) antara dua instant yang berada di dalam jadwal kerja. */
export function workingMs(from: number, to: number, tz: string): number {
  if (to <= from) return 0
  const last = localDate(new Date(to), tz)
  let ms = 0
  for (let d = localDate(new Date(from), tz); d <= last; d = addDaysStr(d, 1)) {
    for (const [a, b] of shiftsOf(d, tz)) ms += Math.max(0, Math.min(to, b) - Math.max(from, a))
  }
  return ms
}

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

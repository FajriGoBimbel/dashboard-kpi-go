import { appTimezone } from '../config/env'
import type { KpiValue } from '../domain/kpi'

const num = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 })

export function fmtNumber(v: number | null | undefined): string {
  return v === null || v === undefined || Number.isNaN(v) ? '-' : num.format(v)
}

export function fmtKpi(v: number | null, unit: KpiValue['unit']): string {
  if (v === null) return '-'
  switch (unit) {
    case 'sp':
      return `${num.format(v)} SP`
    case 'items':
      return num.format(v)
    case 'percent':
      return `${num.format(v)}%`
    case 'days':
      return `${num.format(v)} hari`
    case 'hours':
      return `${num.format(v)} jam`
  }
}

const dt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: appTimezone })
const d = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: appTimezone })

/** Jam desimal menjadi jam dan menit, mis. 254.32 -> "254 jam 19 mnt". */
export function fmtHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return '-'
  const m = Math.round(hours * 60)
  const h = Math.floor(m / 60)
  return [h && `${h} jam`, (m % 60 || !h) && `${m % 60} mnt`].filter(Boolean).join(' ')
}

export const fmtDateTime = (iso: string | null | undefined) => (iso ? dt.format(new Date(iso)) : '-')
export const fmtDate = (iso: string | null | undefined) => (iso ? d.format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) : '-')

export function fmtRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'belum pernah'
  const s = Math.round((now - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'baru saja'
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`
  return `${Math.floor(s / 86400)} hari lalu`
}

export function fmtBytes(n: number | undefined): string {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(1)} ${u[i]}`
}

import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { appTimezone } from '../config/env'
import type { Filters } from '../domain/kpi'
import { monthEnd, monthLabel } from '../domain/period'
import { addDaysStr, diffDaysStr, localDate } from '../domain/time'

/** Filter global tersimpan di URL (FR-07, PRD 3.5). */

export const MAX_RANGE_DAYS = 366
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Default: bulan berjalan (periode task mengikuti field Month/Years project). */
export function defaultRange(today = localDate(new Date(), appTimezone)) {
  const m = today.slice(0, 7)
  return { from: `${m}-01`, to: monthEnd(m) }
}

/** "Oktober 2026" atau "Agustus 2026 – Oktober 2026" bila rentang = bulan penuh, selain itu null. */
export function periodLabel(from: string, to: string): string | null {
  if (!from.endsWith('-01') || to !== monthEnd(to.slice(0, 7))) return null
  const a = monthLabel(from.slice(0, 7))
  const b = monthLabel(to.slice(0, 7))
  return a === b ? a : `${a} – ${b}`
}

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : [])

export function parseFilters(sp: URLSearchParams): { filters: Filters; rangeClamped: boolean } {
  const def = defaultRange()
  let from = sp.get('from') ?? ''
  let to = sp.get('to') ?? ''
  if (!DATE_RE.test(from)) from = def.from
  if (!DATE_RE.test(to)) to = def.to
  if (from > to) [from, to] = [to, from]
  let rangeClamped = false
  if (diffDaysStr(from, to) + 1 > MAX_RANGE_DAYS) {
    from = addDaysStr(to, -(MAX_RANGE_DAYS - 1))
    rangeClamped = true
  }
  return {
    filters: {
      projectIds: list(sp.get('project')),
      iterationId: sp.get('iteration') || null,
      teamId: sp.get('team') || null,
      memberIds: list(sp.get('member')),
      categories: list(sp.get('category')),
      statuses: list(sp.get('status')),
      from,
      to,
    },
    rangeClamped,
  }
}

export function useFilters() {
  const [sp, setSp] = useSearchParams()
  const parsed = useMemo(() => parseFilters(sp), [sp])
  const update = (patch: Record<string, string | string[] | null>) => {
    const next = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(patch)) {
      const s = Array.isArray(v) ? v.join(',') : v
      if (s) next.set(k, s)
      else next.delete(k)
    }
    setSp(next, { replace: true })
  }
  return { ...parsed, update, search: sp.toString() }
}

import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { appTimezone } from '../config/env'
import type { Filters } from '../domain/kpi'
import { addDaysStr, diffDaysStr, localDate } from '../domain/time'

/** Filter global tersimpan di URL (FR-07, PRD 3.5). */

export const MAX_RANGE_DAYS = 366
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function defaultRange(today = localDate(new Date(), appTimezone)) {
  return { from: addDaysStr(today, -89), to: today }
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
      memberId: sp.get('member') || null,
      categories: list(sp.get('category')),
      labels: list(sp.get('label')),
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

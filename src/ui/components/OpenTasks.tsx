import { useState } from 'react'
import { appTimezone } from '../../config/env'
import { diffDaysStr, localDate } from '../../domain/time'
import { fmtDate } from '../format'
import { useItems, useMembers } from '../hooks'

/** Daftar task pada periode yang belum Production (belum Done), urut target date terdekat. */
export function OpenTasks({ ids }: { ids: string[] }) {
  const items = useItems(ids)
  const members = useMembers()
  const login = new Map(members.map((m) => [m.id, m.login]))
  const [today] = useState(() => localDate(new Date(), appTimezone))
  const sorted = [...items].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || (a.number ?? 0) - (b.number ?? 0))

  if (!ids.length) return <p className="py-6 text-center text-sm text-muted">Semua task pada periode ini sudah Production.</p>
  return (
    <div className="max-h-80 overflow-auto">
      <table className="table">
        <thead className="sticky top-0 bg-panel">
          <tr>
            <th>Task</th>
            <th>Assignee</th>
            <th>Status</th>
            <th>Target</th>
            <th className="text-right">Lewat</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((it) => {
            const late = it.dueDate ? diffDaysStr(it.dueDate, today) : null
            const overdue = late !== null && late > 0
            return (
              <tr key={it.id}>
                <td className="max-w-xs">
                  {it.url ? (
                    <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
                      {it.title}
                    </a>
                  ) : (
                    it.title
                  )}
                  <div className="text-xs text-muted">{it.number ? `#${it.number}` : '(draft)'}</div>
                </td>
                <td className="text-xs">{it.assigneeIds.map((a) => login.get(a) ?? a).join(', ') || '-'}</td>
                <td className="whitespace-nowrap text-xs">{it.currentStatus ?? '-'}</td>
                <td className={`whitespace-nowrap text-xs ${overdue ? 'font-semibold text-bad' : ''}`}>
                  {fmtDate(it.dueDate)}
                </td>
                <td className={`whitespace-nowrap text-right text-xs tabular-nums ${overdue ? 'font-semibold text-bad' : 'text-muted'}`}>
                  {late === null ? '-' : overdue ? `${late} hari` : late === 0 ? 'hari ini' : `sisa ${-late} hari`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Task Rejected pada periode: dianggap selesai pada tanggal status berubah ke Rejected, tidak dihitung di KPI. */
export function RejectedTasks({ rejected }: { rejected: { id: string; rejectedAt: string }[] }) {
  const items = useItems(rejected.map((x) => x.id))
  const members = useMembers()
  const login = new Map(members.map((m) => [m.id, m.login]))
  const byId = new Map(items.map((it) => [it.id, it]))
  if (!rejected.length) return null
  return (
    <details className="mt-3 rounded-md border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        Task Rejected ({rejected.length}) <span className="font-normal text-muted">· dianggap selesai, tidak dihitung di KPI</span>
      </summary>
      <div className="max-h-60 overflow-auto">
        <table className="table">
          <thead className="sticky top-0 bg-panel">
            <tr>
              <th>Task</th>
              <th>Assignee</th>
              <th>Status</th>
              <th>Selesai (Rejected)</th>
            </tr>
          </thead>
          <tbody>
            {rejected.map(({ id, rejectedAt }) => {
              const it = byId.get(id)
              if (!it) return null
              return (
                <tr key={id}>
                  <td className="max-w-xs">
                    {it.url ? (
                      <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
                        {it.title}
                      </a>
                    ) : (
                      it.title
                    )}
                    <div className="text-xs text-muted">{it.number ? `#${it.number}` : '(draft)'}</div>
                  </td>
                  <td className="text-xs">{it.assigneeIds.map((a) => login.get(a) ?? a).join(', ') || '-'}</td>
                  <td className="whitespace-nowrap text-xs">{it.currentStatus ?? '-'}</td>
                  <td className="whitespace-nowrap text-xs">{fmtDate(rejectedAt)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}

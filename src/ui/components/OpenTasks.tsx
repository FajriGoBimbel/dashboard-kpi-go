import { useState } from 'react'
import { appTimezone } from '../../config/env'
import { localDate } from '../../domain/time'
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
          </tr>
        </thead>
        <tbody>
          {sorted.map((it) => {
            const overdue = !!it.dueDate && it.dueDate < today
            return (
              <tr key={it.id}>
                <td className="max-w-xs">
                  {it.url ? (
                    <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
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
                  {overdue && ' (lewat)'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

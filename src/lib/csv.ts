import type { WorkItem } from '../db/types'

/** Ekspor CSV (FR-17). Sel yang diawali =,+,-,@ diberi prefix ' untuk mencegah formula injection. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          let s = v === null || v === undefined ? '' : String(v)
          if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`
          return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(','),
    )
    .join('\r\n')
}

export function itemsToCsv(items: WorkItem[]): string {
  return toCsv([
    ['id', 'type', 'number', 'title', 'url', 'state', 'status', 'kategori', 'level', 'estimasi_jam', 'sp_master', 'bonus', 'alasan_bonus', 'story_points', 'sp_status', 'perlu_dilengkapi', 'due_date', 'created_at', 'closed_at', 'merged_at', 'labels'],
    ...items.map((it) => [
      it.id,
      it.type,
      it.number,
      it.title,
      it.url,
      it.state,
      it.currentStatus,
      it.taskCategory ?? it.rawCategory,
      it.level ?? it.rawLevel,
      it.estimateHours,
      it.spBase,
      it.bonus,
      it.bonusReason,
      it.storyPoints,
      it.spStatus,
      it.spMissing.join('; '),
      it.dueDate,
      it.githubCreatedAt,
      it.closedAt,
      it.mergedAt,
      it.labels.join('; '),
    ]),
  ])
}

export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCsv(filename: string, csv: string) {
  downloadFile(filename, '﻿' + csv, 'text/csv;charset=utf-8')
}

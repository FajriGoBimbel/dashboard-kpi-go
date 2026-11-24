import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { appTimezone } from '../config/env'
import { db } from '../db/db'
import { categoryResolver, type DsmItem } from '../domain/dsm'
import { localDate } from '../domain/time'
import { dsmDb } from '../dsm/db'
import { DEFAULT_DSM_SETTINGS, type DsmSettings, type ProjectLink } from '../dsm/types'

const dayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dayShortFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
export const fmtDay = (date: string) => dayFmt.format(new Date(`${date}T12:00:00Z`))
export const fmtDayShort = (date: string) => dayShortFmt.format(new Date(`${date}T12:00:00Z`)).replace(',', '')

export function useToday() {
  const [today] = useState(() => localDate(new Date(), appTimezone))
  return today
}

export function useDsmSettings(): DsmSettings {
  return useLiveQuery(async () => ({ ...DEFAULT_DSM_SETTINGS, ...((await dsmDb.dsmSettings.get('settings'))?.value as Partial<DsmSettings> | undefined) }), [], DEFAULT_DSM_SETTINGS)
}

/** Seluruh catatan DSM (tim kecil: ribuan baris per tahun). undefined = masih memuat. */
export function useDsmData() {
  return useLiveQuery(async () => {
    const [entries, attendance, days] = await Promise.all([dsmDb.dsmEntries.toArray(), dsmDb.dsmAttendance.toArray(), dsmDb.dsmDays.toArray()])
    return { entries, attendance, days }
  })
}

/** Task (bukan PR) dari database dashboard + penentu kategori status. */
export function useDsmItems() {
  const items = useLiveQuery(() => db.workItems.filter((w) => w.type !== 'pull_request').toArray(), [], [] as DsmItem[])
  const mappings = useLiveQuery(() => db.statusMappings.toArray(), [], [])
  const catOf = useMemo(() => categoryResolver(mappings), [mappings])
  return { items, catOf }
}

export function useProjectLinks(): ProjectLink[] {
  return useLiveQuery(async () => ((await dsmDb.dsmSettings.get('projectLinks'))?.value as ProjectLink[] | undefined) ?? [], [], [] as ProjectLink[])
}

export function useLastBackup(): string | null | undefined {
  return useLiveQuery(async () => ((await dsmDb.dsmSettings.get('lastBackupAt'))?.value as string | undefined) ?? null)
}

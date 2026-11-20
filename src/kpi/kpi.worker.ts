/// <reference lib="webworker" />
import { liveQuery } from 'dexie'
import { db } from '../db/db'
import { computeKpis, type Filters, type KpiData, type KpiResult } from '../domain/kpi'

/**
 * KPI Engine di Web Worker (NFR-02). Data dibaca dari IndexedDB lewat liveQuery sehingga
 * KPI dihitung ulang otomatis saat sync, mapping status, target, atau master SP berubah.
 */

export type KpiWorkerRequest = { type: 'compute'; requestId: number; filters: Filters; tz: string }
export type KpiWorkerResponse =
  | { type: 'result'; requestId: number; result: KpiResult }
  | { type: 'error'; requestId: number; message: string }

let data: KpiData | null = null
let last: KpiWorkerRequest | null = null
let debounce: ReturnType<typeof setTimeout> | null = null
const memo = new Map<string, KpiResult>()

function run(req: KpiWorkerRequest) {
  if (!data) return
  const key = JSON.stringify([req.filters, req.tz])
  try {
    let result = memo.get(key)
    if (!result) {
      result = computeKpis(data, req.filters, req.tz)
      if (memo.size > 20) memo.clear()
      memo.set(key, result)
    }
    self.postMessage({ type: 'result', requestId: req.requestId, result } satisfies KpiWorkerResponse)
  } catch (e) {
    self.postMessage({ type: 'error', requestId: req.requestId, message: (e as Error).message } satisfies KpiWorkerResponse)
  }
}

liveQuery(async () => {
  const [items, history, reviews, iterations, mappings, teams, targets, members] = await Promise.all([
    db.workItems.toArray(),
    db.statusHistory.toArray(),
    db.prReviews.toArray(),
    db.iterations.toArray(),
    db.statusMappings.toArray(),
    db.teams.toArray(),
    db.kpiTargets.toArray(),
    db.members.toArray(),
  ])
  return { items, history, reviews, iterations, mappings, teams, targets, members } satisfies KpiData
}).subscribe({
  next: (d) => {
    data = d
    memo.clear()
    // Debounce: saat sync menulis banyak halaman, hitung ulang paling cepat tiap 400 ms.
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(() => last && run(last), 400)
  },
  error: (e) => console.error('[kpi] liveQuery error', e),
})

self.onmessage = (ev: MessageEvent<KpiWorkerRequest>) => {
  last = ev.data
  run(ev.data)
}

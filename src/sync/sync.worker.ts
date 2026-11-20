/// <reference lib="webworker" />
import { getConfig } from '../config/env'
import { db } from '../db/db'
import { recomputeAllStoryPoints, runSync } from './engine'

export type SyncWorkerRequest = { type: 'sync'; full?: boolean; reason: string } | { type: 'recompute' }
export type SyncWorkerResponse =
  | { type: 'sync-done'; ok: boolean; skipped?: boolean; errors: string[] }
  | { type: 'recompute-done'; changed: number }

const LOCK = 'team-kpi-sync'
const channel = new BroadcastChannel('team-kpi-data')

async function handle(msg: SyncWorkerRequest): Promise<SyncWorkerResponse> {
  if (msg.type === 'recompute') {
    // Gunakan lock yang sama agar tidak bertabrakan dengan sync.
    const changed = await navigator.locks.request(LOCK, () => recomputeAllStoryPoints(db))
    channel.postMessage({ type: 'data-changed' })
    return { type: 'recompute-done', changed }
  }
  // Hanya satu sinkronisasi di seluruh tab (NFR-07).
  const result = await navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return null
    console.info('[sync] mulai', { reason: msg.reason, full: !!msg.full })
    const r = await runSync(db, getConfig(), { full: msg.full })
    console.info('[sync] selesai', { ok: r.ok, items: r.itemsProcessed, errors: r.errors.length })
    return r
  })
  if (!result) return { type: 'sync-done', ok: true, skipped: true, errors: [] }
  channel.postMessage({ type: 'data-changed' })
  return { type: 'sync-done', ok: result.ok, errors: result.errors }
}

self.onmessage = async (ev: MessageEvent<SyncWorkerRequest>) => {
  try {
    self.postMessage(await handle(ev.data))
  } catch (e) {
    console.error('[sync] error tak terduga', e)
    self.postMessage({ type: 'sync-done', ok: false, errors: [(e as Error).message] } satisfies SyncWorkerResponse)
  }
}

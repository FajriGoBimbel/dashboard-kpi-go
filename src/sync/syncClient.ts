import { useSyncExternalStore } from 'react'
import { getConfig } from '../config/env'
import { db, getMeta } from '../db/db'
import type { SyncWorkerRequest, SyncWorkerResponse } from './sync.worker'
import type { RateLimit } from './github'
import { refreshSession } from './session'

/** Pengendali sinkronisasi di thread utama: worker, polling, online/offline (FR-04, NFR-03, NFR-09). */

let worker: Worker | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let busy = false
const listeners = new Set<() => void>()
const waiters: ((r: SyncWorkerResponse) => void)[] = []

function setBusy(v: boolean) {
  busy = v
  listeners.forEach((l) => l())
}

export function useSyncBusy(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => busy,
  )
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./sync.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev: MessageEvent<SyncWorkerResponse>) => {
      waiters.shift()?.(ev.data)
    }
  }
  return worker
}

function send(msg: SyncWorkerRequest): Promise<SyncWorkerResponse> {
  return new Promise((resolve) => {
    waiters.push(resolve)
    getWorker().postMessage(msg)
  })
}

export async function triggerSync(reason: string, full = false): Promise<SyncWorkerResponse | null> {
  if (busy) return null // cegah sync ganda dari tab yang sama
  if (!navigator.onLine) return null
  setBusy(true)
  try {
    const r = await send({ type: 'sync', reason, full })
    // Sesi gh kedaluwarsa/dicabut: perbarui status koneksi di UI.
    if (r.type === 'sync-done' && r.errors.some((e) => e.includes('401'))) void refreshSession()
    return r
  } finally {
    setBusy(false)
    scheduleNext()
  }
}

export async function triggerRecompute(): Promise<void> {
  await send({ type: 'recompute' })
}

/** Interval polling, diperpanjang bila sisa rate limit rendah (NFR-03). */
async function nextDelayMs(): Promise<number> {
  const base = getConfig().pollIntervalMinutes * 60_000
  const rl = await getMeta<RateLimit | null>('rateLimit', null)
  if (!rl || !rl.limit) return base
  const ratio = rl.remaining / rl.limit
  if (ratio < 0.1) return Math.max(base * 4, new Date(rl.resetAt).getTime() - Date.now())
  if (ratio < 0.25) return base * 2
  return base
}

function scheduleNext() {
  if (timer) clearTimeout(timer)
  void nextDelayMs().then((ms) => {
    timer = setTimeout(() => void triggerSync('polling'), ms)
  })
}

let started = false
export function startSyncLoop() {
  if (started) return
  started = true
  void triggerSync('startup')
  window.addEventListener('online', () => void triggerSync('online'))
}

/** Reset data lokal (FR-18, NFR-06): hapus seluruh IndexedDB lalu muat ulang. */
export async function resetLocalData() {
  worker?.terminate()
  worker = null
  db.close()
  await db.delete()
  location.reload()
}

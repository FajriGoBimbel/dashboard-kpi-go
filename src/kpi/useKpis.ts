import { useEffect, useRef, useState } from 'react'
import { appTimezone } from '../config/env'
import type { Filters, KpiResult } from '../domain/kpi'
import type { KpiWorkerRequest, KpiWorkerResponse } from './kpi.worker'

let worker: Worker | null = null
let nextId = 1
const subscribers = new Map<number, (r: KpiWorkerResponse) => void>()

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./kpi.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev: MessageEvent<KpiWorkerResponse>) => subscribers.get(ev.data.requestId)?.(ev.data)
  }
  return worker
}

/** Hitung KPI di worker; hasil ter-update otomatis saat data lokal berubah. */
export function useKpis(filters: Filters | null): { result: KpiResult | null; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ result: KpiResult | null; loading: boolean; error: string | null }>({
    result: null,
    loading: true,
    error: null,
  })
  const key = JSON.stringify(filters)
  const idRef = useRef(0)

  useEffect(() => {
    if (!filters) return
    const id = nextId++
    idRef.current = id
    setState((s) => ({ ...s, loading: true }))
    subscribers.set(id, (msg) => {
      if (idRef.current !== id) return
      if (msg.type === 'result') setState({ result: msg.result, loading: false, error: null })
      else setState((s) => ({ ...s, loading: false, error: msg.message }))
    })
    getWorker().postMessage({ type: 'compute', requestId: id, filters, tz: appTimezone } satisfies KpiWorkerRequest)
    return () => {
      subscribers.delete(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return state
}

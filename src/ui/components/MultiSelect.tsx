import { useEffect, useId, useRef, useState } from 'react'
export interface MultiOption {
  id: string
  label: string
  /** Teks tambahan untuk pencarian (mis. nama lengkap). */
  search?: string
  hint?: string
}

/**
 * Dropdown pilih banyak dengan pencarian (filter `x=a,b,c` di URL). Kosong = semua.
 * Dipakai untuk filter Anggota dan Status.
 */
export function MultiSelect({
  id,
  options,
  value,
  onChange,
  allLabel,
  unit,
}: {
  id: string
  options: MultiOption[]
  value: string[]
  onChange: (ids: string[]) => void
  allLabel: string
  unit: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const selected = new Set(value)

  // Tutup saat klik di luar atau tekan Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const needle = q.trim().toLowerCase()
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle) || (o.search ?? '').toLowerCase().includes(needle)) : options
  const toggle = (v: string) => onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v])
  const labelOf = new Map(options.map((o) => [o.id, o.label]))
  const summary = !value.length ? allLabel : value.length === 1 ? (labelOf.get(value[0]) ?? `1 ${unit}`) : `${value.length} ${unit} dipilih`

  return (
    <div ref={root} className="relative">
      <button
        id={id}
        type="button"
        className="input flex w-full items-center justify-between gap-2 text-left"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        title={value.map((v) => labelOf.get(v) ?? v).join(', ')}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="truncate">{summary}</span>
        <span aria-hidden="true" className="text-muted">▾</span>
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-line bg-panel p-2 shadow-lg">
          <input className="input mb-2 w-full" placeholder={`Cari ${unit}…`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label={`Cari ${unit}`} />
          <div className="mb-2 flex justify-between text-xs">
            <button type="button" className="text-accent-ink underline" onClick={() => onChange([...new Set([...value, ...shown.map((o) => o.id)])])}>
              Pilih {needle ? 'hasil' : 'semua'}
            </button>
            <button type="button" className="text-muted underline" disabled={!value.length} onClick={() => onChange([])}>
              Kosongkan
            </button>
          </div>
          <ul id={listId} role="listbox" aria-multiselectable="true" className="max-h-64 overflow-y-auto">
            {shown.map((o) => (
              <li key={o.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-raised">
                  <input type="checkbox" checked={selected.has(o.id)} onChange={() => toggle(o.id)} />
                  <span className="truncate">{o.label}</span>
                  {o.hint && <span className="text-xs text-muted">{o.hint}</span>}
                </label>
              </li>
            ))}
            {!shown.length && <li className="px-1 py-2 text-sm text-muted">Tidak ada yang cocok.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

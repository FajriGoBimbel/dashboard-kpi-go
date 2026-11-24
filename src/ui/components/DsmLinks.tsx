import { useState } from 'react'
import { normalizeLink } from '../../domain/dsm'
import { dsm } from '../../dsm'
import { useProjectLinks } from '../dsmHooks'
import { useProjects } from '../hooks'

/** Link Project di halaman DSM: project GitHub yang tersinkron + tautan tambahan pengguna. */
export function DsmLinks() {
  const links = useProjectLinks()
  const projects = useProjects()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [error, setError] = useState<string | null>(null)
  const saved = new Set(links.map((l) => l.url))
  const synced = projects.flatMap((p) => {
    const href = p.isSynced && p.url ? normalizeLink(p.url) : null
    return href && !saved.has(href) ? [{ id: p.id, label: p.title, url: href }] : []
  })

  const close = () => {
    setOpen(false)
    setUrl('')
    setLabel('')
    setError(null)
  }
  const save = async () => {
    try {
      await dsm.addLink(url, label)
      close()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="no-print">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Link Project</span>
        {synced.map((l) => (
          <a key={l.id} className="chip" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
            {l.label}
          </a>
        ))}
        {links.map((l) => (
          <span key={l.id} className="chip pr-1">
            <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
              {l.label}
            </a>
            <button className="icon-btn h-5 w-5" onClick={() => confirm(`Hapus link "${l.label}"?`) && void dsm.removeLink(l.id)} aria-label={`Hapus link ${l.label}`}>
              ×
            </button>
          </span>
        ))}
        {!open && (
          <button className="text-accent-ink hover:underline" onClick={() => setOpen(true)}>
            + Tambah link
          </button>
        )}
      </div>
      {open && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="min-w-0 flex-1 basis-72">
            <label className="label" htmlFor="link-url">
              Tautan
            </label>
            <input id="link-url" className="input w-full" placeholder="https://github.com/orgs/GO-Bimbel/projects/8" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="link-label">
              Nama (opsional)
            </label>
            <input id="link-label" className="input w-48" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <button className="btn btn-primary" disabled={!url.trim()}>
            Simpan link
          </button>
          <button type="button" className="btn" onClick={close}>
            Batal
          </button>
          {error && (
            <p className="w-full text-sm text-bad" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}

import { useState } from 'react'

/** Foto profil GitHub; inisial bila tidak ada atau gagal dimuat. */
export function Avatar({ login, url, className = 'h-8 w-8' }: { login: string; url: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (url && failed !== url)
    return <img src={url} alt="" className={`shrink-0 rounded-full bg-raised ${className}`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)} />
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-raised text-xs font-semibold text-muted ${className}`} aria-hidden="true">
      {login.slice(0, 2).toUpperCase()}
    </span>
  )
}

import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'

// Harus sama dengan public/theme.js (dipasang sebelum halaman digambar).
const KEY = 'team-kpi-theme'
const CHROME_COLOR: Record<Theme, string> = { dark: '#000000', light: '#f4f4f4' }
const listeners = new Set<() => void>()

const current = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

function apply(theme: Theme) {
  if (theme === 'light') document.documentElement.dataset.theme = 'light'
  else delete document.documentElement.dataset.theme
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', CHROME_COLOR[theme])
  listeners.forEach((l) => l())
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Penyimpanan diblokir: tema tetap berlaku sampai halaman dimuat ulang.
  }
  apply(theme)
}

function subscribe(onChange: () => void) {
  // Tab lain mengganti tema, atau data situs dihapus (key null).
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) apply(e.newValue === 'light' ? 'light' : 'dark')
  }
  listeners.add(onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onStorage)
  }
}

/** Mode tampilan di browser ini. Default gelap, tidak mengikuti pengaturan sistem. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, current)

/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { githubProxyPlugin } from './server/githubProxy.ts'

/**
 * CSP hanya untuk build produksi (NFR-05): hanya asal sendiri (GitHub dipanggil lewat proxy /api/github).
 * Tidak dipasang saat dev karena HMR Vite memakai skrip inline dan WebSocket.
 */
function cspPlugin(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://avatars.githubusercontent.com",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ')
  return {
    name: 'kpi-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
  }
}

export default defineConfig(({ mode }) => ({
  // GITHUB_TOKEN (tanpa VITE_) hanya dibaca server; kosong = pakai sesi `gh auth`.
  plugins: [react(), tailwindcss(), cspPlugin(), githubProxyPlugin({ envToken: loadEnv(mode, process.cwd(), '').GITHUB_TOKEN })],
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}))

import { z } from 'zod'

/**
 * Skema ENV (FR-02, NFR-15). Token GitHub TIDAK lagi lewat ENV browser:
 * koneksi diambil otomatis dari sesi `gh` oleh proxy server (lihat server/githubProxy.ts).
 */
export const envSchema = z.object({
  VITE_GITHUB_ORG: z.string().trim().min(1, 'wajib diisi'),
  VITE_GITHUB_PROJECT_NUMBERS: z
    .string()
    .trim()
    .min(1, 'wajib diisi')
    .refine(
      (v) => v.split(',').every((p) => /^\d+$/.test(p.trim())),
      'harus berupa daftar angka dipisah koma, mis. 1,2,5',
    ),
  VITE_SYNC_POLL_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
  VITE_GITHUB_FIELD_STATUS: z.string().trim().min(1).default('Status'),
  VITE_GITHUB_FIELD_CATEGORY: z.string().trim().min(1).default('Kategori'),
  VITE_GITHUB_FIELD_LEVEL: z.string().trim().min(1).default('Level'),
  VITE_GITHUB_FIELD_ESTIMATE_HOURS: z.string().trim().min(1).default('ESTIMASI (Hours)'),
  VITE_GITHUB_FIELD_BONUS: z.string().trim().min(1).default('Bonus'),
  VITE_GITHUB_FIELD_BONUS_REASON: z.string().trim().min(1).default('Alasan Bonus'),
  VITE_GITHUB_FIELD_DUE_DATE: z.string().trim().min(1).default('Due Date'),
  VITE_GITHUB_FIELD_MONTH: z.string().trim().min(1).default('Month'),
  VITE_GITHUB_FIELD_YEAR: z.string().trim().min(1).default('Years'),
  VITE_APP_TIMEZONE: z
    .string()
    .trim()
    .default('Asia/Jakarta')
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz })
        return true
      } catch {
        return false
      }
    }, 'zona waktu IANA tidak valid'),
})

export interface AppConfig {
  org: string
  projectNumbers: number[]
  pollIntervalMinutes: number
  fields: {
    status: string
    category: string
    level: string
    estimateHours: string
    bonus: string
    bonusReason: string
    dueDate: string
    /** Field periode task (single select bulan, mis. "Oktober"). */
    month: string
    year: string
  }
  timezone: string
}

export type EnvResult =
  | { ok: true; config: AppConfig }
  | { ok: false; issues: { variable: string; message: string }[] }

/** Kosongkan string kosong agar default skema berlaku. */
function clean(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim() === '') continue
    out[k] = v
  }
  return out
}

export function parseEnv(raw: Record<string, unknown>): EnvResult {
  const res = envSchema.safeParse(clean(raw))
  if (!res.success) {
    return {
      ok: false,
      issues: res.error.issues.map((i) => ({
        variable: String(i.path[0] ?? '?'),
        message: i.code === 'invalid_type' ? 'wajib diisi' : i.message,
      })),
    }
  }
  const e = res.data
  return {
    ok: true,
    config: {
      org: e.VITE_GITHUB_ORG,
      projectNumbers: [...new Set(e.VITE_GITHUB_PROJECT_NUMBERS.split(',').map((p) => Number(p.trim())))],
      pollIntervalMinutes: e.VITE_SYNC_POLL_INTERVAL_MINUTES,
      fields: {
        status: e.VITE_GITHUB_FIELD_STATUS,
        category: e.VITE_GITHUB_FIELD_CATEGORY,
        level: e.VITE_GITHUB_FIELD_LEVEL,
        estimateHours: e.VITE_GITHUB_FIELD_ESTIMATE_HOURS,
        bonus: e.VITE_GITHUB_FIELD_BONUS,
        bonusReason: e.VITE_GITHUB_FIELD_BONUS_REASON,
        dueDate: e.VITE_GITHUB_FIELD_DUE_DATE,
        month: e.VITE_GITHUB_FIELD_MONTH,
        year: e.VITE_GITHUB_FIELD_YEAR,
      },
      timezone: e.VITE_APP_TIMEZONE,
    },
  }
}

export const env: EnvResult = parseEnv(import.meta.env as unknown as Record<string, unknown>)

/** Hanya untuk kode yang dijalankan setelah validasi berhasil. */
export function getConfig(): AppConfig {
  if (!env.ok) throw new Error('Konfigurasi ENV tidak valid')
  return env.config
}

/** Zona waktu aman untuk modul yang berjalan meski ENV tidak valid. */
export const appTimezone = env.ok ? env.config.timezone : 'Asia/Jakarta'

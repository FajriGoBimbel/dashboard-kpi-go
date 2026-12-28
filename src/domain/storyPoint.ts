import type { Level, SpStatus, StoryPointMaster, WorkItem } from '../db/types'

export interface MasterCategoryDef {
  key: string
  label: string
  emoji: string
  points: [number, number, number] // simple, medium, complex
  isConfirmed: boolean
  aliases?: string[]
}

/** Tabel Master Story Point (PRD 3.3). 4 kategori terakhir = nilai usulan. */
export const MASTER_SEED: MasterCategoryDef[] = [
  { key: 'bug', label: 'Bug', emoji: '🐞', points: [1, 2, 4], isConfirmed: true },
  { key: 'enhance', label: 'Enhance', emoji: '✨', points: [2, 4, 8], isConfirmed: true, aliases: ['enhancement'] },
  { key: 'slicing', label: 'Slicing', emoji: '🎨', points: [2, 4, 8], isConfirmed: true },
  { key: 'integration', label: 'Integration', emoji: '🔗', points: [2, 4, 8], isConfirmed: true, aliases: ['integrasi'] },
  { key: 'refactor', label: 'Refactor', emoji: '🔄', points: [2, 4, 8], isConfirmed: true },
  { key: 'test', label: 'Test', emoji: '🧪', points: [1, 2, 4], isConfirmed: true, aliases: ['testing'] },
  { key: 'list_endpoint', label: 'List Endpoint', emoji: '📋', points: [0.5, 1, 2], isConfirmed: true },
  { key: 'security', label: 'Security', emoji: '🔒', points: [2, 4, 8], isConfirmed: false },
  { key: 'setup_configuration', label: 'Setup Configuration', emoji: '⚙️', points: [1, 2, 4], isConfirmed: false, aliases: ['setup config', 'setup'] },
  { key: 'analisis', label: 'Analisis', emoji: '🔍', points: [1, 2, 4], isConfirmed: false, aliases: ['analysis'] },
  { key: 'wireframe', label: 'Wireframe', emoji: '🖼️', points: [1, 2, 4], isConfirmed: false },
]

export const LEVELS: Level[] = ['simple', 'medium', 'complex']
export const LEVEL_LABEL: Record<Level, string> = { simple: 'Simple', medium: 'Medium', complex: 'Complex' }

export function categoryLabel(key: string | null): string {
  if (!key) return '-'
  const def = MASTER_SEED.find((c) => c.key === key)
  return def ? `${def.emoji} ${def.label}` : key
}

export function buildMasterSeed(now = new Date().toISOString()): StoryPointMaster[] {
  return MASTER_SEED.flatMap((c) =>
    LEVELS.map((level, i) => ({
      id: `${c.key}:${level}`,
      taskCategory: c.key,
      level,
      points: c.points[i],
      isConfirmed: c.isConfirmed,
      updatedAt: now,
    })),
  )
}

/** Buang emoji/simbol, rapikan spasi, huruf kecil. */
function baseNormalize(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Component}\u{FE0F}\u{200D}]/gu, (ch) => (/[0-9#*]/.test(ch) ? ch : ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase()
}

/** "🐞 Bug" / "bug" / "List-Endpoint" -> kunci kategori master, atau null bila tidak dikenal. */
export function normalizeCategory(raw: string | null | undefined): string | null {
  if (!raw) return null
  const n = baseNormalize(raw)
  if (!n) return null
  const asKey = n.replace(/ /g, '_')
  for (const c of MASTER_SEED) {
    if (c.key === asKey || baseNormalize(c.label) === n) return c.key
    if (c.aliases?.some((a) => baseNormalize(a) === n)) return c.key
  }
  return null
}

/** "S"/"Simple"/"🟢 simple" -> simple, dst. */
export function normalizeLevel(raw: string | null | undefined): Level | null {
  if (!raw) return null
  const n = baseNormalize(raw)
  if (n === 's' || n === 'simple') return 'simple'
  if (n === 'm' || n === 'medium') return 'medium'
  if (n === 'c' || n === 'complex') return 'complex'
  // "S - Simple", "Simple (S)"
  const words = n.split(' ')
  if (words.includes('simple')) return 'simple'
  if (words.includes('medium')) return 'medium'
  if (words.includes('complex')) return 'complex'
  return null
}

export interface SpInput {
  rawCategory: string | null
  rawLevel: string | null
  /** Bonus SP dari field project (kosong = 0). */
  bonus: number | null | undefined
}

export interface SpResult {
  taskCategory: string | null
  level: Level | null
  bonus: number | null
  spMasterId: string | null
  spBase: number | null
  storyPoints: number | null
  spStatus: SpStatus
  /** Field yang kurang / tidak dikenal, untuk daftar "Perlu dilengkapi". */
  spMissing: string[]
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** SP Task = SP Master (Kategori, Level) + Bonus. Estimasi jam tidak lagi dipakai. */
export function computeStoryPoints(input: SpInput, master: Map<string, StoryPointMaster>): SpResult {
  const taskCategory = normalizeCategory(input.rawCategory)
  const level = normalizeLevel(input.rawLevel)
  const b = input.bonus
  const bonusValid = b === null || b === undefined || Number.isFinite(b)
  const bonus = typeof b === 'number' && bonusValid ? b : null

  const missing: string[] = []
  const unknown: string[] = []
  if (!input.rawCategory) missing.push('kategori')
  else if (!taskCategory) unknown.push('kategori')
  if (!input.rawLevel) missing.push('level')
  else if (!level) unknown.push('level')
  if (!bonusValid) missing.push('bonus (tidak valid)')

  const row = taskCategory && level ? master.get(`${taskCategory}:${level}`) : undefined
  if (taskCategory && level && !row) unknown.push('master SP')

  const base = { taskCategory, level, bonus }
  if (unknown.length) {
    return { ...base, spMasterId: null, spBase: null, storyPoints: null, spStatus: 'unmapped', spMissing: [...unknown.map((u) => `${u} tidak dikenal`), ...missing] }
  }
  if (missing.length || !row) {
    return { ...base, spMasterId: null, spBase: null, storyPoints: null, spStatus: 'incomplete', spMissing: missing }
  }
  return {
    ...base,
    spMasterId: row.id,
    spBase: row.points,
    storyPoints: round2(row.points + (bonus ?? 0)),
    spStatus: 'complete',
    spMissing: [],
  }
}

/** Item dengan SP dari master saja, untuk membandingkan KPI tanpa bonus. */
export const withoutBonus = (it: WorkItem): WorkItem => ({ ...it, bonus: null, bonusReason: null, storyPoints: it.storyPoints === null ? null : it.spBase })

export function masterMap(rows: StoryPointMaster[]): Map<string, StoryPointMaster> {
  return new Map(rows.map((r) => [r.id, r]))
}

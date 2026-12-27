import { describe, expect, it } from 'vitest'
import { buildMasterSeed, computeStoryPoints, masterMap, normalizeCategory, normalizeLevel } from '../src/domain/storyPoint'

const master = masterMap(buildMasterSeed())
const sp = (rawCategory: string | null, rawLevel: string | null, bonus: number | null | undefined) =>
  computeStoryPoints({ rawCategory, rawLevel, bonus }, master)

describe('Master SP seed', () => {
  it('berisi 33 baris (11 kategori x 3 level), 4 kategori baru belum terkonfirmasi', () => {
    const rows = buildMasterSeed()
    expect(rows).toHaveLength(33)
    const unconfirmed = new Set(rows.filter((r) => !r.isConfirmed).map((r) => r.taskCategory))
    expect([...unconfirmed].sort()).toEqual(['analisis', 'security', 'setup_configuration', 'wireframe'])
  })
})

describe('Rumus SP = SP Master + Bonus', () => {
  it('TASK A: Bug Simple bonus 1 = 2 SP', () => {
    const r = sp('Bug', 'Simple', 1)
    expect(r.storyPoints).toBe(2)
    expect(r.spBase).toBe(1)
    expect(r.spStatus).toBe('complete')
    expect(r.spMasterId).toBe('bug:simple')
  })
  it('TASK B: Enhance Medium bonus 3 = 7 SP', () => {
    expect(sp('Enhance', 'Medium', 3).storyPoints).toBe(7)
  })
  it('TASK C: List Endpoint Simple bonus 2 = 2.5 SP', () => {
    expect(sp('List Endpoint', 'Simple', 2).storyPoints).toBe(2.5)
  })
  it('bonus desimal dibulatkan 2 desimal', () => {
    expect(sp('Bug', 'Complex', 1.555).storyPoints).toBe(5.56)
    expect(sp('List Endpoint', 'Medium', 0.1 + 0.2).storyPoints).toBe(1.3)
  })
  it('bonus 0 / kosong = SP master saja', () => {
    expect(sp('Test', 'Simple', 0).storyPoints).toBe(1)
    expect(sp('Test', 'Simple', null)).toMatchObject({ storyPoints: 1, spStatus: 'complete', spMissing: [] })
    expect(sp('Test', 'Simple', undefined).storyPoints).toBe(1)
  })
})

describe('Normalisasi kategori & level', () => {
  it.each([
    ['🐞 Bug', 'bug'],
    ['bug', 'bug'],
    ['BUG', 'bug'],
    ['📋 List Endpoint', 'list_endpoint'],
    ['list-endpoint', 'list_endpoint'],
    ['⚙️ Setup Configuration', 'setup_configuration'],
    ['🖼️ Wireframe', 'wireframe'],
    ['🔍 Analisis', 'analisis'],
    ['✨ Enhance', 'enhance'],
    ['Unknown', null],
  ])('%s -> %s', (raw, key) => expect(normalizeCategory(raw)).toBe(key))

  it.each([
    ['S', 'simple'],
    ['m', 'medium'],
    ['C', 'complex'],
    ['Simple', 'simple'],
    ['🟢 Medium', 'medium'],
    ['S - Simple', 'simple'],
    ['Huge', null],
  ])('%s -> %s', (raw, level) => expect(normalizeLevel(raw)).toBe(level))
})

describe('Kualitas data (FR-13)', () => {
  it('bonus tidak valid (teks) -> incomplete, SP tidak dihitung', () => {
    const r = sp('Bug', 'Simple', Number.NaN)
    expect(r.spStatus).toBe('incomplete')
    expect(r.storyPoints).toBeNull()
    expect(r.spMissing).toEqual(['bonus (tidak valid)'])
  })
  it('kategori & level kosong -> incomplete dengan daftar field kurang', () => {
    expect(sp(null, null, 2).spMissing).toEqual(['kategori', 'level'])
  })
  it('kategori tidak dikenal -> unmapped', () => {
    const r = sp('Dokumentasi', 'Simple', 1)
    expect(r.spStatus).toBe('unmapped')
    expect(r.spMissing[0]).toContain('kategori')
  })
  it('level tidak dikenal -> unmapped', () => {
    expect(sp('Bug', 'XL', 1).spStatus).toBe('unmapped')
  })
  it('master diubah -> SP berubah', () => {
    const m2 = masterMap(buildMasterSeed().map((r) => (r.id === 'bug:simple' ? { ...r, points: 3 } : r)))
    expect(computeStoryPoints({ rawCategory: 'Bug', rawLevel: 'S', bonus: 1 }, m2).storyPoints).toBe(4)
  })
})

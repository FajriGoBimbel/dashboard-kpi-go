import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { db } from '../../db/db'
import type { KpiTarget, StatusCategory, StoryPointMaster, Team } from '../../db/types'
import { KPI_KEYS, KPI_META } from '../../domain/kpi'
import { STATUS_CATEGORIES, countsWork, marksFinished } from '../../domain/statusMapping'
import { LEVELS, LEVEL_LABEL, MASTER_SEED, buildMasterSeed, round2 } from '../../domain/storyPoint'
import { downloadFile } from '../../lib/csv'
import { exportSettings, importSettings, parseSettingsFile, type SettingsFile } from '../../lib/settingsIO'
import { triggerRecompute } from '../../sync/syncClient'
import { DsmSettingsTab } from '../components/DsmSettings'
import { PageHeader } from '../components/Layout'
import { useMembers, useProjects, useTeams } from '../hooks'

const TABS = [
  { key: 'tim', label: 'Tim' },
  { key: 'dsm', label: 'DSM' },
  { key: 'status', label: 'Pemetaan status' },
  { key: 'master', label: 'Master Story Point' },
  { key: 'target', label: 'Target KPI' },
  { key: 'ekspor', label: 'Ekspor / Impor' },
] as const

const uid = () => crypto.randomUUID()

export function SettingsPage() {
  const [sp, setSp] = useSearchParams()
  const tab = TABS.find((t) => t.key === sp.get('tab'))?.key ?? 'tim'
  return (
    <>
      <PageHeader title="Pengaturan" subtitle="Disimpan lokal di browser ini (IndexedDB). Bagikan ke rekan lewat Ekspor/Impor." />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.key ? 'border-accent-ink font-medium text-accent-ink' : 'border-transparent text-muted hover:text-ink'}`}
            onClick={() => setSp({ tab: t.key }, { replace: true })}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'tim' && <TeamsTab />}
      {tab === 'dsm' && <DsmSettingsTab />}
      {tab === 'status' && <StatusTab />}
      {tab === 'master' && <MasterTab />}
      {tab === 'target' && <TargetsTab />}
      {tab === 'ekspor' && <ExportTab />}
    </>
  )
}

// ---------------- Tim (FR-09) ----------------

function TeamsTab() {
  const teams = useTeams()
  const members = useMembers()
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const addTeam = async () => {
    const n = name.trim()
    if (!n) return
    if (teams.some((t) => t.name.toLowerCase() === n.toLowerCase())) return setErr('Nama tim sudah dipakai.')
    await db.teams.add({ id: uid(), name: n, memberIds: [] })
    setName('')
    setErr(null)
  }
  const toggle = (t: Team, memberId: string) =>
    db.teams.update(t.id, { memberIds: t.memberIds.includes(memberId) ? t.memberIds.filter((m) => m !== memberId) : [...t.memberIds, memberId] })

  const visible = members.filter((m) => !query || m.login.toLowerCase().includes(query.toLowerCase()) || (m.name ?? '').toLowerCase().includes(query.toLowerCase()))

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-2 p-4">
        <div>
          <label className="label" htmlFor="team-name">Nama tim baru</label>
          <input id="team-name" className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void addTeam()} />
        </div>
        <button className="btn btn-primary" onClick={() => void addTeam()}>
          Tambah tim
        </button>
        {err && <span className="text-sm text-bad">{err}</span>}
      </div>
      {!members.length && <p className="text-sm text-muted">Belum ada anggota. Anggota diisi otomatis dari GitHub setelah sinkronisasi.</p>}
      {teams.length > 0 && members.length > 0 && (
        <div className="card overflow-x-auto">
          <div className="p-3">
            <input className="input w-64" placeholder="Cari anggota…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cari anggota" />
            <span className="ml-3 text-xs text-muted">Satu anggota boleh berada di lebih dari satu tim.</span>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Anggota</th>
                {teams.map((t) => (
                  <th key={t.id} className="text-center">
                    <div>{t.name}</div>
                    <div className="mt-1 flex justify-center gap-2 font-normal normal-case">
                      <button
                        className="text-accent-ink hover:underline"
                        onClick={() => {
                          const n = prompt('Nama tim baru', t.name)?.trim()
                          if (n && !teams.some((x) => x.id !== t.id && x.name.toLowerCase() === n.toLowerCase())) void db.teams.update(t.id, { name: n })
                        }}
                      >
                        ubah
                      </button>
                      <button
                        className="text-bad hover:underline"
                        onClick={() => {
                          if (confirm(`Hapus tim "${t.name}" beserta targetnya?`)) {
                            void db.transaction('rw', db.teams, db.kpiTargets, async () => {
                              await db.teams.delete(t.id)
                              await db.kpiTargets.where('teamId').equals(t.id).delete()
                            })
                          }
                        }}
                      >
                        hapus
                      </button>
                    </div>
                    <div className="font-normal normal-case">{t.memberIds.length} anggota</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className="font-medium">{m.login}</span> {m.name && <span className="text-muted">{m.name}</span>}
                    {!m.isActive && <span className="badge ml-1 bg-canvas text-muted">nonaktif</span>}
                  </td>
                  {teams.map((t) => (
                    <td key={t.id} className="text-center">
                      <input type="checkbox" aria-label={`${m.login} di ${t.name}`} checked={t.memberIds.includes(m.id)} onChange={() => void toggle(t, m.id)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------- Pemetaan status (FR-10) ----------------

function StatusTab() {
  const projects = useProjects()
  const mappings = useLiveQuery(() => db.statusMappings.toArray(), [], [])
  const counts = useLiveQuery(
    async () => {
      const c = new Map<string, number>()
      await db.workItems.where('isDeleted').equals(0).each((w) => {
        if (w.currentStatus) c.set(`${w.projectId}:${w.currentStatus}`, (c.get(`${w.projectId}:${w.currentStatus}`) ?? 0) + 1)
      })
      return c
    },
    [],
    new Map<string, number>(),
  )
  const set = (id: string, category: StatusCategory) => db.statusMappings.update(id, { category, isSuggested: false })

  if (!projects.length) return <p className="text-sm text-muted">Belum ada project tersinkron.</p>
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        KPI memakai kategori hasil pemetaan, bukan nama status mentah. Status "Belum dipetakan" dikecualikan dari KPI berbasis status. Saran otomatis ditandai
        "saran". Switch "Hitung jam pengerjaan" menentukan status yang durasinya dijumlahkan sebagai jam pengerjaan, dihitung selama task di-assign ke PIC dan hanya di jam kerja (Senin–Kamis 9–17, istirahat 12–13; Jumat 9–17, istirahat 11.30–13.30; Sabtu 9–16, istirahat 12–13); bawaannya mengikuti kategori In Progress.
        Bila status akhir (mis. Done) diaktifkan, jamnya terus bertambah. Switch "Tanda selesai" menentukan status yang berarti PIC selesai mengerjakan (bawaan:
        kategori In Review): yang dipakai tanggal pertama masuk ke salah satunya, diulang bila task kembali ke Backlog/In Progress. Task yang tidak pernah
        melewatinya memakai tanggal naik prod.
      </p>
      {projects.map((p) => {
        const rows = mappings.filter((m) => m.projectId === p.id)
        return (
          <section key={p.id} className="card overflow-x-auto">
            <h2 className="px-4 pt-3 text-sm font-semibold">{p.title}</h2>
            <table className="table">
              <thead>
                <tr>
                  <th>Status GitHub</th>
                  <th className="text-right">Item</th>
                  <th>Kategori standar</th>
                  <th>Hitung jam pengerjaan</th>
                  <th>Tanda selesai</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td>
                      {m.githubStatusName}
                      {!p.statusOptions.includes(m.githubStatusName) && <span className="badge ml-2 bg-canvas text-muted">tidak ada lagi di project</span>}
                    </td>
                    <td className="text-right tabular-nums">{counts.get(m.id) ?? 0}</td>
                    <td>
                      <select
                        className={`input ${m.category === 'unmapped' ? 'border-warn text-warn' : ''}`}
                        value={m.category}
                        onChange={(e) => void set(m.id, e.target.value as StatusCategory)}
                        aria-label={`Kategori untuk status ${m.githubStatusName}`}
                      >
                        {STATUS_CATEGORIES.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      {m.isSuggested && m.category !== 'unmapped' && <span className="badge ml-2 bg-accent-soft text-accent-ink">saran</span>}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch"
                        checked={countsWork(m)}
                        onChange={(e) => void db.statusMappings.update(m.id, { countsWork: e.target.checked })}
                        aria-label={`Hitung jam pengerjaan untuk status ${m.githubStatusName}`}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch"
                        checked={marksFinished(m)}
                        onChange={(e) => void db.statusMappings.update(m.id, { marksFinished: e.target.checked })}
                        aria-label={`Tanda selesai untuk status ${m.githubStatusName}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )
      })}
    </div>
  )
}

// ---------------- Master SP (FR-19) ----------------

function MasterTab() {
  const loaded = useLiveQuery(() => db.storyPointMaster.toArray(), [])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const rows: StoryPointMaster[] = loaded ?? []
  const byId = new Map(rows.map((r) => [r.id, r]))
  const dirty = Object.keys(draft).length > 0

  const save = async () => {
    const now = new Date().toISOString()
    const updates: StoryPointMaster[] = []
    for (const [id, v] of Object.entries(draft)) {
      const n = Number(v.replace(',', '.'))
      if (!Number.isFinite(n) || n < 0) return setMsg(`Nilai tidak valid untuk ${id}`)
      const r = byId.get(id)
      if (r) updates.push({ ...r, points: round2(n), updatedAt: now })
    }
    await db.storyPointMaster.bulkPut(updates)
    setDraft({})
    setMsg('Disimpan. Menghitung ulang SP seluruh item…')
    await triggerRecompute()
    setMsg('Master SP disimpan dan SP seluruh item telah dihitung ulang.')
  }

  const toggleConfirmed = async (key: string, confirmed: boolean) => {
    await db.storyPointMaster.where('id').startsWith(`${key}:`).modify({ isConfirmed: confirmed, updatedAt: new Date().toISOString() })
  }

  if (!loaded) return <p className="text-sm text-muted">Memuat…</p>
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Rumus: <code className="rounded bg-canvas px-1">SP Task = SP Master (Kategori, Level) + Bonus</code>. Bonus kosong = 0. Contoh: Bug Simple (1) + bonus 1 = 2 SP.
      </p>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Kategori</th>
              {LEVELS.map((l) => (
                <th key={l} className="text-right">
                  {LEVEL_LABEL[l]}
                </th>
              ))}
              <th>Status nilai</th>
            </tr>
          </thead>
          <tbody>
            {MASTER_SEED.map((c) => {
              const confirmed = LEVELS.every((l) => byId.get(`${c.key}:${l}`)?.isConfirmed === true)
              return (
                <tr key={c.key}>
                  <td className="font-medium">
                    {c.emoji} {c.label}
                  </td>
                  {LEVELS.map((l) => {
                    const id = `${c.key}:${l}`
                    return (
                      <td key={l} className="text-right">
                        <input
                          className="input w-20 text-right tabular-nums"
                          inputMode="decimal"
                          aria-label={`SP ${c.label} ${LEVEL_LABEL[l]}`}
                          value={draft[id] ?? String(byId.get(id)?.points ?? '')}
                          onChange={(e) => setDraft((d) => ({ ...d, [id]: e.target.value }))}
                        />
                      </td>
                    )
                  })}
                  <td>
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={confirmed} onChange={(e) => void toggleConfirmed(c.key, e.target.checked)} />
                      {confirmed ? 'Sesuai master' : <span className="text-warn">Usulan, perlu konfirmasi</span>}
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary" disabled={!dirty} onClick={() => void save()}>
          Simpan & hitung ulang SP
        </button>
        <button className="btn" disabled={!dirty} onClick={() => setDraft({})}>
          Batal
        </button>
        <button
          className="btn"
          onClick={async () => {
            if (!confirm('Kembalikan Master SP ke nilai bawaan PRD?')) return
            await db.storyPointMaster.bulkPut(buildMasterSeed())
            setDraft({})
            await triggerRecompute()
            setMsg('Master SP dikembalikan ke nilai bawaan.')
          }}
        >
          Kembalikan bawaan
        </button>
        {msg && <span className="text-sm text-muted">{msg}</span>}
      </div>
    </div>
  )
}

// ---------------- Target KPI (FR-14) ----------------

function TargetsTab() {
  const teams = useTeams()
  const targets = useLiveQuery(() => db.kpiTargets.toArray(), [], [] as KpiTarget[])
  const [form, setForm] = useState(() => ({ teamId: '__all__', kpiKey: 'velocity', targetValue: '', comparator: 'gte' as 'gte' | 'lte', validFrom: new Date().toISOString().slice(0, 10), validTo: '' }))
  const [err, setErr] = useState<string | null>(null)
  const teamName = (id: string) => (id === '__all__' ? 'Semua (organisasi)' : (teams.find((t) => t.id === id)?.name ?? '(tim terhapus)'))

  const add = async () => {
    const v = Number(form.targetValue.replace(',', '.'))
    if (!form.targetValue || !Number.isFinite(v)) return setErr('Nilai target wajib angka.')
    if (form.validTo && form.validTo < form.validFrom) return setErr('Tanggal akhir sebelum tanggal mulai.')
    await db.kpiTargets.add({ id: uid(), teamId: form.teamId, kpiKey: form.kpiKey, targetValue: v, comparator: form.comparator, validFrom: form.validFrom, validTo: form.validTo || null })
    setForm((f) => ({ ...f, targetValue: '' }))
    setErr(null)
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Target dievaluasi untuk tim yang dipilih di filter (atau "Semua" bila tidak ada tim dipilih) dan periode yang beririsan.</p>
      <div className="card grid grid-cols-2 items-end gap-3 p-4 md:grid-cols-7">
        <div>
          <label className="label" htmlFor="t-team">Tim</label>
          <select id="t-team" className="input w-full" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })}>
            <option value="__all__">Semua (organisasi)</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 md:col-span-1">
          <label className="label" htmlFor="t-kpi">KPI</label>
          <select id="t-kpi" className="input w-full" value={form.kpiKey} onChange={(e) => setForm({ ...form, kpiKey: e.target.value, comparator: KPI_META[e.target.value as keyof typeof KPI_META].better === 'higher' ? 'gte' : 'lte' })}>
            {KPI_KEYS.map((k) => (
              <option key={k} value={k}>
                {KPI_META[k].label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-cmp">Pembanding</label>
          <select id="t-cmp" className="input w-full" value={form.comparator} onChange={(e) => setForm({ ...form, comparator: e.target.value as 'gte' | 'lte' })}>
            <option value="gte">≥ (minimal)</option>
            <option value="lte">≤ (maksimal)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-val">Nilai</label>
          <input id="t-val" className="input w-full" inputMode="decimal" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="t-from">Berlaku dari</label>
          <input id="t-from" type="date" className="input w-full" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="t-to">Sampai (opsional)</label>
          <input id="t-to" type="date" className="input w-full" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
        </div>
        <button className="btn btn-primary" onClick={() => void add()}>
          Tambah target
        </button>
        {err && <p className="col-span-full text-sm text-bad">{err}</p>}
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Tim</th>
              <th>KPI</th>
              <th>Target</th>
              <th>Masa berlaku</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {targets.map((t) => (
              <tr key={t.id}>
                <td>{teamName(t.teamId)}</td>
                <td>{KPI_META[t.kpiKey as keyof typeof KPI_META]?.label ?? t.kpiKey}</td>
                <td>
                  {t.comparator === 'gte' ? '≥' : '≤'} {t.targetValue}
                </td>
                <td>
                  {t.validFrom} – {t.validTo ?? 'seterusnya'}
                </td>
                <td className="text-right">
                  <button className="text-sm text-bad hover:underline" onClick={() => void db.kpiTargets.delete(t.id)}>
                    hapus
                  </button>
                </td>
              </tr>
            ))}
            {!targets.length && (
              <tr>
                <td colSpan={5} className="text-muted">
                  Belum ada target.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ---------------- Ekspor / Impor (FR-20) ----------------

function ExportTab() {
  const [pending, setPending] = useState<SettingsFile | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  const doExport = async () => {
    const data = await exportSettings(db)
    downloadFile(`team-kpi-pengaturan-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json')
    setMsg({ tone: 'ok', text: 'Pengaturan diekspor.' })
  }

  const onFile = async (f: File | undefined) => {
    setPending(null)
    if (!f) return
    const res = parseSettingsFile(await f.text())
    if (!res.ok) return setMsg({ tone: 'err', text: `Impor ditolak, data tidak diubah. ${res.error}` })
    setPending(res.data)
    setMsg(null)
  }

  const apply = async (mode: 'replace' | 'merge') => {
    if (!pending) return
    await importSettings(db, pending, mode)
    setPending(null)
    await triggerRecompute()
    setMsg({ tone: 'ok', text: `Pengaturan diimpor (${mode === 'replace' ? 'menggantikan' : 'digabung'}). KPI dan SP dihitung ulang.` })
  }

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="text-sm font-semibold">Ekspor pengaturan</h2>
        <p className="mt-1 text-sm text-muted">File JSON berisi tim, pemetaan status, target KPI, dan master SP. Data item tidak ikut (selalu dari sinkronisasi GitHub).</p>
        <button className="btn btn-primary mt-3" onClick={() => void doExport()}>
          Ekspor pengaturan
        </button>
      </section>
      <section className="card p-4">
        <h2 className="text-sm font-semibold">Impor pengaturan</h2>
        <input type="file" accept="application/json,.json" className="mt-2 text-sm" onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Pilih file pengaturan JSON" />
        {pending && (
          <div className="mt-3 rounded-md border border-line bg-canvas p-3 text-sm">
            <p>
              File valid: {pending.teams.length} tim, {pending.statusMappings.length} mapping status, {pending.kpiTargets.length} target, {pending.storyPointMaster.length}{' '}
              baris master SP (diekspor {pending.exportedAt}).
            </p>
            <div className="mt-2 flex gap-2">
              <button className="btn btn-primary" onClick={() => void apply('merge')}>
                Gabungkan
              </button>
              <button className="btn btn-danger" onClick={() => confirm('Ganti tim, mapping, dan target lokal dengan isi file?') && void apply('replace')}>
                Gantikan
              </button>
              <button className="btn" onClick={() => setPending(null)}>
                Batal
              </button>
            </div>
          </div>
        )}
      </section>
      {msg && <p className={`text-sm ${msg.tone === 'ok' ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
    </div>
  )
}

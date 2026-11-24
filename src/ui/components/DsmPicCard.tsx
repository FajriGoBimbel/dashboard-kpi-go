import { useState } from 'react'
import type { Member, StatusCategory, WorkItem } from '../../db/types'
import { attendanceId, capFor, closeProblems, picDay, remainingSp, searchTasks, suggestTasks, taskRef, type DsmItem } from '../../domain/dsm'
import { dsm } from '../../dsm'
import { PRESENCE_LABEL, RESULT_LABEL, type DsmAttendance, type DsmEntry, type DsmResult, type DsmSettings, type DsmSource, type Presence } from '../../dsm/types'
import { fmtNumber } from '../format'

const SOURCE_LABEL: Record<DsmSource, string> = { carry: 'lanjutan', start_date: 'Start Date', in_progress: 'in progress', in_review: 'review/staging', manual: 'manual' }

const RESULT_TONE: Record<DsmResult, string> = {
  plan: '',
  done: 'border-good text-good',
  continue: 'border-ink',
  blocked: 'border-bad text-bad',
  cancelled: 'text-muted',
}

interface Props {
  date: string
  member: Pick<Member, 'id' | 'login'>
  entries: DsmEntry[]
  attendance: DsmAttendance[]
  items: DsmItem[]
  catOf: (it: WorkItem) => StatusCategory
  settings: DsmSettings
  closed: boolean
  showProblems: boolean
}

/** Kartu satu PIC pada halaman DSM harian. `entries` = seluruh catatan (untuk sisa SP & usulan). */
export function DsmPicCard({ date, member, entries, attendance, items, catOf, settings, closed, showProblems }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [activity, setActivity] = useState('')
  const [adding, setAdding] = useState(false)
  const pic = { id: member.id, login: member.login }

  const mine = entries.filter((e) => e.memberId === member.id)
  const today = mine.filter((e) => e.date === date).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const att = attendance.find((a) => a.id === attendanceId(date, member.id))
  const cap = att?.spCap ?? capFor(settings, member.id)
  const s = picDay(today)
  const problems = showProblems ? closeProblems(today) : new Map<string, string>()
  const itemById = new Map(items.map((it) => [it.id, it]))

  const run = async (p: Promise<void>) => {
    try {
      await p
      setError(null)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  const suggestions = closed ? [] : suggestTasks(member.id, date, items, entries, catOf)
  const main = suggestions.filter((x) => x.source !== 'in_review')
  const review = suggestions.filter((x) => x.source === 'in_review')
  const taken = new Set(today.map((e) => e.workItemId))
  const searching = query.trim() !== ''
  const found = (adding ? searchTasks(items, query) : [])
    .filter((it) => !it.isDeleted && !taken.has(it.id) && catOf(it) !== 'rejected')
    .sort((a, b) => Number(b.assigneeIds.includes(member.id)) - Number(a.assigneeIds.includes(member.id)) || (b.number ?? 0) - (a.number ?? 0))
    .slice(0, 8)
  const absent = att !== undefined && att.presence !== 'present'

  const add = async (it: DsmItem, source: DsmSource) => {
    if ((await run(dsm.addTask(date, pic, it.id, source))) && source === 'manual') setQuery('')
  }

  const pick = (it: DsmItem, source: DsmSource) => (
    <li key={it.id} className="flex items-start gap-3">
      <button className="btn shrink-0 px-2 py-0.5 text-xs" onClick={() => void add(it, source)} aria-label={`Tambah ${it.title}`}>
        Tambah
      </button>
      <div className="min-w-0 text-sm">
        {it.title}
        <div className="flex flex-wrap gap-x-3 text-xs text-muted">
          <span>{taskRef(it.number, it.url)}</span>
          <span>{it.currentStatus ?? 'tanpa status'}</span>
          <span className={it.spStatus === 'complete' ? '' : 'text-warn'}>{it.spStatus === 'complete' ? `${fmtNumber(it.storyPoints)} SP` : 'tanpa SP'}</span>
          {source !== 'manual' && source !== 'in_review' && <span className="text-accent-ink">{SOURCE_LABEL[source]}</span>}
        </div>
      </div>
    </li>
  )

  return (
    <section className={`card overflow-hidden ${absent ? 'opacity-70' : ''}`} aria-label={`DSM ${member.login}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <h2 className="min-w-36 text-base font-semibold">{member.login}</h2>
        <div className="segmented" role="group" aria-label={`Kehadiran ${member.login}`}>
          {(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => (
            <button key={p} type="button" aria-pressed={att?.presence === p} disabled={closed} onClick={() => void run(dsm.setPresence(date, pic, p))}>
              {PRESENCE_LABEL[p]}
            </button>
          ))}
        </div>
        <span className="text-sm text-muted">
          {s.tasks ? `${s.tasks} task, ${s.done} selesai` : 'Belum ada task'}
          {s.noSp > 0 && `, ${s.noSp} tanpa SP`}
        </span>
        <SpMeter done={s.spDone} plan={s.spPlan} cap={cap} />
      </header>

      {error && (
        <p className="border-t border-line bg-bad-soft px-4 py-2 text-sm text-bad" role="alert">
          {error}
        </p>
      )}

      {today.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {today.map((e) => {
            const live = e.workItemId ? itemById.get(e.workItemId) : undefined
            const snap = e.snapshot
            const left = remainingSp(snap?.sp ?? null, mine.filter((x) => x.workItemId === e.workItemId && x.date !== date))
            const shared = snap?.assignees.filter((l) => l !== member.login) ?? []
            const problem = problems.get(e.id)
            return (
              <li key={e.id} className={`dsm-row ${problem ? 'bg-bad-soft' : ''}`}>
                <div className="min-w-0">
                  {snap?.url ? (
                    <a href={snap.url} target="_blank" rel="noopener noreferrer" className="task-link font-medium">
                      {snap.title}
                    </a>
                  ) : (
                    <span className="font-medium">{snap?.title ?? e.manualTitle}</span>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{e.workItemId ? taskRef(snap?.number ?? null, snap?.url ?? null) : 'Kegiatan lain'}</span>
                    {snap?.status && <span>{snap.status}</span>}
                    {snap?.category && <span>{snap.category}</span>}
                    {shared.length > 0 && <span>bersama {shared.map((l) => `@${l}`).join(', ')}</span>}
                    {live && catOf(live) === 'rejected' && <span className="badge bg-bad-soft text-bad">Rejected</span>}
                    {live?.isDeleted === 1 && <span className="badge bg-raised text-muted">Dihapus dari project</span>}
                  </div>
                  {problem && <div className="mt-1 text-xs font-medium text-bad">{problem}</div>}
                </div>

                <select
                  className={`input w-full py-1 ${RESULT_TONE[e.result]}`}
                  value={e.result}
                  disabled={closed}
                  onChange={(ev) => void run(dsm.updateEntry(e.id, { result: ev.target.value as DsmResult }))}
                  aria-label={`Hasil ${snap?.title ?? e.manualTitle}`}
                >
                  {(Object.keys(RESULT_LABEL) as DsmResult[]).map((r) => (
                    <option key={r} value={r}>
                      {RESULT_LABEL[r]}
                    </option>
                  ))}
                </select>

                {e.workItemId ? (
                  snap?.sp == null ? (
                    <span className="text-xs text-warn">Tanpa SP</span>
                  ) : (
                    <div className="flex items-end gap-2 text-xs text-muted">
                      <label>
                        Rencana
                        <SpInput label={`SP rencana ${snap.title}`} value={e.spPlan} disabled={closed} onSave={(v) => run(dsm.updateEntry(e.id, { spPlan: v }))} />
                      </label>
                      <label>
                        Dikerjakan
                        <SpInput
                          label={`SP dikerjakan ${snap.title}`}
                          value={e.spDone}
                          disabled={closed || e.result === 'plan' || e.result === 'cancelled'}
                          onSave={(v) => run(dsm.updateEntry(e.id, { spDone: v }))}
                        />
                      </label>
                      <span className="pb-1.5 whitespace-nowrap tabular-nums" title="Sisa SP / SP task">
                        dari {fmtNumber(left)}
                        {left !== snap.sp && ` (total ${fmtNumber(snap.sp)})`}
                      </span>
                    </div>
                  )
                ) : (
                  <span />
                )}

                <NoteInput value={e.note} disabled={closed} required={e.result === 'blocked'} onSave={(v) => run(dsm.updateEntry(e.id, { note: v }))} />

                {closed ? (
                  <span />
                ) : (
                  <button
                    className="icon-btn dsm-remove"
                    title="Hapus dari DSM"
                    aria-label={`Hapus ${snap?.title ?? e.manualTitle} dari DSM`}
                    onClick={() => ((e.spDone === 0 && !e.note) || confirm('Hapus catatan ini dari DSM?')) && void run(dsm.removeEntry(e.id))}
                  >
                    ×
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {!closed && !adding && (
        <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-2">
          <button className="text-sm font-medium text-accent-ink hover:underline" onClick={() => setAdding(true)}>
            + Tambah task
          </button>
          {main.length > 0 && <span className="text-xs text-muted">{main.length} usulan</span>}
        </div>
      )}

      {!closed && adding && (
        <div className="no-print space-y-4 border-t border-line bg-canvas px-4 py-4">
          <div className="flex items-start gap-2">
            <input
              className="input w-full max-w-xl"
              placeholder="Cari judul, #nomor, atau tempel link issue / Project"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={`Cari task untuk ${member.login}`}
              autoFocus
            />
            <button className="btn ml-auto" onClick={() => setAdding(false)}>
              Selesai
            </button>
          </div>
          {searching ? (
            found.length ? (
              <ul className="space-y-2">{found.map((it) => pick(it, 'manual'))}</ul>
            ) : (
              <p className="text-sm text-muted">Tidak ada task yang cocok. Pastikan task sudah ada di project dan sudah tersinkron.</p>
            )
          ) : (
            <>
              {main.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Usulan hari ini</h3>
                  <ul className="space-y-2">{main.map((x) => pick(x.item, x.source))}</ul>
                </div>
              )}
              {review.length > 0 && (
                <details open={main.length === 0}>
                  <summary className="cursor-pointer text-sm font-semibold">Sedang review / staging ({review.length})</summary>
                  <ul className="mt-2 space-y-2">{review.slice(0, 10).map((x) => pick(x.item, x.source))}</ul>
                  {review.length > 10 && <p className="mt-2 text-xs text-muted">Ditampilkan 10 terbaru, sisanya lewat pencarian.</p>}
                </details>
              )}
              {!main.length && !review.length && <p className="text-sm text-muted">Tidak ada usulan. Cari task di kolom atas.</p>}
            </>
          )}
          <form
            className="flex flex-wrap gap-2 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault()
              void run(dsm.addActivity(date, pic, activity)).then((ok) => ok && setActivity(''))
            }}
          >
            <input className="input w-72" placeholder="Kegiatan tanpa tiket, mis. rapat" value={activity} onChange={(e) => setActivity(e.target.value)} aria-label={`Kegiatan lain ${member.login}`} />
            <button className="btn" disabled={!activity.trim()}>
              Tambah kegiatan
            </button>
          </form>
        </div>
      )}
    </section>
  )
}

/** Capaian SP terhadap batas harian: isi hijau = dikerjakan, garis = rencana. */
function SpMeter({ done, plan, cap }: { done: number; plan: number; cap: number }) {
  const over = done > cap
  const pct = (v: number) => `${Math.min(100, cap > 0 ? (v / cap) * 100 : 0)}%`
  return (
    <div className="ml-auto flex items-center gap-3">
      <div className="text-right text-sm leading-tight">
        <div className="tabular-nums">
          <strong className={over ? 'text-warn' : ''}>{fmtNumber(done)}</strong>
          <span className="text-muted"> / {fmtNumber(cap)} SP</span>
        </div>
        <div className={`text-xs ${plan > cap || over ? 'text-warn' : 'text-muted'}`}>
          {over ? '⚠ melebihi batas' : plan > cap ? `⚠ rencana ${fmtNumber(plan)} melebihi batas` : `rencana ${fmtNumber(plan)}`}
        </div>
      </div>
      <div className="relative h-3 w-32 overflow-hidden rounded-sm bg-raised" role="img" aria-label={`Dikerjakan ${fmtNumber(done)} SP, rencana ${fmtNumber(plan)} SP, batas ${fmtNumber(cap)} SP`}>
        <div className={`absolute inset-y-0 left-0 ${over ? 'bg-meter-over' : 'bg-meter'}`} style={{ width: pct(done) }} />
        {plan > 0 && plan < cap && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: pct(plan) }} />}
      </div>
    </div>
  )
}

/** Angka SP: disimpan saat keluar dari kolom / Enter; kembali ke nilai tersimpan bila ditolak. */
function SpInput({ value, disabled, label, onSave }: { value: number; disabled: boolean; label: string; onSave: (v: number) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = async () => {
    if (draft === null) return
    const v = draft.trim() === '' ? 0 : Number(draft.replace(',', '.'))
    if (v !== value) await onSave(v)
    setDraft(null)
  }
  return (
    <input
      className="input mt-0.5 block w-16 py-1 text-right tabular-nums disabled:border-line disabled:text-muted"
      inputMode="decimal"
      aria-label={label}
      disabled={disabled}
      value={draft ?? String(value).replace('.', ',')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

function NoteInput({ value, disabled, required, onSave }: { value: string; disabled: boolean; required: boolean; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className={`input w-full py-1 disabled:border-line ${required && !(draft ?? value).trim() ? 'border-bad' : ''}`}
      placeholder={required ? 'Tulis kendalanya (wajib)' : disabled ? '' : 'Catatan'}
      aria-label="Catatan"
      disabled={disabled}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) void onSave(draft).then(() => setDraft(null))
        else setDraft(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

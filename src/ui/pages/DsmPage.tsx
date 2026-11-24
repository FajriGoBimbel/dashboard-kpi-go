import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { picDay, teamSpByDate, weekday } from '../../domain/dsm'
import { addDaysStr } from '../../domain/time'
import { dsm } from '../../dsm'
import { DsmBackupReminder } from '../components/DsmBackup'
import { DsmLinks } from '../components/DsmLinks'
import { DsmPicCard } from '../components/DsmPicCard'
import { PageHeader } from '../components/Layout'
import { fmtDay, useDsmData, useDsmItems, useDsmSettings, useToday } from '../dsmHooks'
import { fmtNumber } from '../format'
import { useMembers, useTeams } from '../hooks'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Daily Standup Meeting: satu akun mencatat task tiap PIC per hari (database lokal). */
export function DsmPage() {
  const [sp, setSp] = useSearchParams()
  const today = useToday()
  const raw = sp.get('tgl') ?? ''
  const date = DATE_RE.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : today
  const teams = useTeams()
  const members = useMembers()
  const settings = useDsmSettings()
  const data = useDsmData()
  const { items, catOf } = useDsmItems()
  const [checkedDate, setCheckedDate] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(patch)) next.set(k, v)
    setSp(next, { replace: true })
    setCheckedDate(null)
    setError(null)
  }

  if (!data) return <p className="text-sm text-muted">Memuat…</p>

  const team = teams.find((t) => t.id === sp.get('team')) ?? teams[0]
  const dayEntries = data.entries.filter((e) => e.date === date)
  const dayAtt = data.attendance.filter((a) => a.date === date)
  const roster = members
    .filter((m) => (team ? team.memberIds.includes(m.id) : m.isActive))
    .map((m) => ({ id: m.id, login: m.login }))
    .sort((a, b) => a.login.localeCompare(b.login))
  const rosterIds = new Set(roster.map((m) => m.id))
  // PIC di luar tim terpilih yang punya catatan: tidak ditampilkan, tapi ikut saat hari ditutup.
  const outside = new Set([...dayEntries, ...dayAtt].filter((x) => !rosterIds.has(x.memberId)).map((x) => x.memberLogin))

  const closed = data.days.find((d) => d.date === date)?.status === 'closed'
  const unclosed = data.days
    .filter((d) => d.status === 'open' && d.date < date && data.entries.some((e) => e.date === d.date))
    .map((d) => d.date)
    .sort()
  const teamEntries = data.entries.filter((e) => rosterIds.has(e.memberId))
  const teamDay = dayEntries.filter((e) => rosterIds.has(e.memberId))
  const s = picDay(teamDay)
  const uniqueTasks = new Set(teamDay.filter((e) => e.workItemId && e.result !== 'cancelled').map((e) => e.workItemId)).size
  const teamSp = teamSpByDate(teamEntries).get(date) ?? 0
  const empty = roster.filter((m) => !dayAtt.some((a) => a.memberId === m.id)).length

  const close = async () => {
    try {
      const problems = await dsm.closeDay(date)
      setCheckedDate(problems.size ? date : null)
      setError(problems.size ? `${problems.size} baris belum lengkap (ditandai merah). Lengkapi lalu tutup lagi.${outside.size ? ` Periksa juga PIC di luar tim ini: ${[...outside].join(', ')}.` : ''}` : null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader
        title="Daily Standup Meeting"
        subtitle={`${fmtDay(date)}. Tersimpan di browser ini (${location.host}).`}
        actions={
          <>
            <Link className="btn" to={{ pathname: '/dsm/laporan', search: `?bulan=${date.slice(0, 7)}${team ? `&team=${team.id}` : ''}` }}>
              Laporan bulanan
            </Link>
            {closed ? (
              <button className="btn" onClick={() => void dsm.reopenDay(date)}>
                Buka kembali
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => void close()}>
                Tutup hari
              </button>
            )}
          </>
        }
      />
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <button className="btn px-2.5" onClick={() => set({ tgl: addDaysStr(date, -1) })} aria-label="Hari sebelumnya">
          ‹
        </button>
        <input type="date" className="input" value={date} onChange={(e) => e.target.value && set({ tgl: e.target.value })} aria-label="Tanggal DSM" />
        <button className="btn px-2.5" onClick={() => set({ tgl: addDaysStr(date, 1) })} aria-label="Hari berikutnya">
          ›
        </button>
        {date !== today && (
          <button className="btn" onClick={() => set({ tgl: today })}>
            Hari ini
          </button>
        )}
        {teams.length > 0 && (
          <select className="input" value={team?.id ?? ''} onChange={(e) => set({ team: e.target.value })} aria-label="Tim">
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                Tim {t.name}
              </option>
            ))}
          </select>
        )}
        {closed && <span className="badge bg-good-soft text-good">Hari ditutup</span>}
        {!settings.workDays.includes(weekday(date)) && <span className="badge bg-raised text-muted">Di luar hari kerja</span>}
      </div>

      <div className="mb-4">
        <DsmLinks />
      </div>

      <dl className="card stats mb-4">
        <Stat label="Task" value={fmtNumber(uniqueTasks)} />
        <Stat label="Selesai" value={fmtNumber(s.done)} />
        <Stat label="SP rencana" value={fmtNumber(s.spPlan)} />
        <Stat label="SP dikerjakan" value={fmtNumber(teamSp)} />
        <Stat label="Kendala" value={fmtNumber(s.blocked)} tone={s.blocked ? 'text-bad' : ''} />
        <Stat label="PIC belum diisi" value={`${empty} dari ${roster.length}`} tone={empty && !closed ? 'text-warn' : ''} />
      </dl>

      <DsmBackupReminder />
      {unclosed.length > 0 && (
        <p className="no-print mb-3 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
          Hari yang belum ditutup:{' '}
          {unclosed.map((d, i) => (
            <span key={d}>
              {i > 0 && ', '}
              <button className="underline" onClick={() => set({ tgl: d })}>
                {fmtDay(d)}
              </button>
            </span>
          ))}
        </p>
      )}
      {error && (
        <p className="mb-3 rounded-md bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      {!roster.length && (
        <p className="card p-6 text-center text-sm text-muted">
          {team ? `Tim "${team.name}" belum punya anggota.` : 'Belum ada anggota.'} Atur di <Link className="text-accent-ink underline" to="/pengaturan?tab=tim">Pengaturan → Tim</Link>.
        </p>
      )}
      <div className="space-y-3">
        {roster.map((m) => (
          <DsmPicCard
            key={`${date}-${m.id}`}
            date={date}
            member={m}
            entries={data.entries}
            attendance={data.attendance}
            items={items}
            catOf={catOf}
            settings={settings}
            closed={closed}
            showProblems={checkedDate === date}
          />
        ))}
      </div>
    </>
  )
}

function Stat({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}

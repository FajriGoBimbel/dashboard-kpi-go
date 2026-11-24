import { Link, useSearchParams } from 'react-router-dom'
import { monthReport, taskRef, type MonthReport } from '../../domain/dsm'
import { addMonths, monthLabel } from '../../domain/period'
import { PRESENCE_LABEL, RESULT_LABEL, type DsmEntry } from '../../dsm/types'
import { downloadCsv, toCsv } from '../../lib/csv'
import { PageHeader } from '../components/Layout'
import { fmtDay, fmtDayShort, useDsmData, useDsmItems, useDsmSettings, useToday } from '../dsmHooks'
import { fmtNumber } from '../format'
import { useMembers, useTeams } from '../hooks'

const titleOf = (e: DsmEntry) => e.snapshot?.title ?? e.manualTitle ?? '-'
const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`)

/** Laporan DSM bulanan, berdasarkan TANGGAL DSM (bukan Month/Years). Tidak memengaruhi KPI. */
export function DsmReportPage() {
  const [sp, setSp] = useSearchParams()
  const today = useToday()
  const raw = sp.get('bulan') ?? ''
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : today.slice(0, 7)
  const teams = useTeams()
  const members = useMembers()
  const settings = useDsmSettings()
  const data = useDsmData()
  const { items, catOf } = useDsmItems()
  const team = teams.find((t) => t.id === sp.get('team'))
  const pic = sp.get('pic') ?? ''

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k === 'team') next.delete('pic')
    setSp(next, { replace: true })
  }

  if (!data) return <p className="text-sm text-muted">Memuat…</p>

  const rejectedIds = new Set(items.filter((it) => catOf(it) === 'rejected').map((it) => it.id))
  const inTeam = (id: string) => !team || team.memberIds.includes(id)
  const rosterIds = new Set((team ? [team] : teams).flatMap((x) => x.memberIds))
  const roster = members.filter((m) => rosterIds.has(m.id)).map((m) => ({ id: m.id, login: m.login }))
  const people = new Map([
    ...roster.map((m) => [m.id, m.login] as const),
    ...[...data.entries, ...data.attendance].filter((x) => inTeam(x.memberId)).map((x) => [x.memberId, x.memberLogin] as const),
  ])
  const picked = people.has(pic) ? pic : ''
  const report = monthReport({
    ym,
    today,
    ...data,
    settings,
    memberIds: picked ? new Set([picked]) : team ? new Set(team.memberIds) : null,
    roster,
    rejectedIds,
  })
  const t = report.total
  const file = `${ym}${team ? `-${team.name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}` : ''}`

  const exportDetail = () =>
    downloadCsv(
      `dsm-rincian-${file}.csv`,
      toCsv([
        ['Tanggal', 'PIC', 'Task', 'Issue', 'Status', 'Kategori', 'SP task', 'SP rencana', 'SP dikerjakan', 'Hasil', 'Catatan', 'Rejected'],
        ...report.entries.map((e) => [
          e.date,
          e.memberLogin,
          titleOf(e),
          e.snapshot ? taskRef(e.snapshot.number, e.snapshot.url) : null,
          e.snapshot?.status ?? null,
          e.workItemId ? (e.snapshot?.category ?? null) : 'Kegiatan lain',
          e.snapshot?.sp ?? null,
          e.spPlan,
          e.spDone,
          RESULT_LABEL[e.result],
          e.note,
          e.workItemId && rejectedIds.has(e.workItemId) ? 'ya' : '',
        ]),
      ]),
    )
  const exportDays = () =>
    downloadCsv(
      `dsm-harian-${file}.csv`,
      toCsv([
        ['Tanggal', 'PIC hadir', 'Total task', 'Selesai', 'Total SP tim', 'SP PIC tertinggi', 'PIC tertinggi', 'PIC melebihi batas', 'Hari ditutup'],
        ...report.days.map((d) => [d.date, d.present, d.tasks, d.done, d.sp, d.maxPicSp, d.maxPicLogin, d.over, d.closed ? 'ya' : 'belum']),
      ]),
    )

  return (
    <div className="dsm-report">
      <PageHeader
        title={`Laporan DSM ${monthLabel(ym)}`}
        subtitle={`${team ? `Tim ${team.name}` : 'Semua tim'}${picked ? `, ${people.get(picked)}` : ''}`}
        actions={
          <>
            <Link className="btn" to={{ pathname: '/dsm', search: team ? `?team=${team.id}` : '' }}>
              Standup harian
            </Link>
            <button className="btn" disabled={!report.entries.length} onClick={exportDetail}>
              CSV rincian
            </button>
            <button className="btn" disabled={!report.days.length} onClick={exportDays}>
              CSV harian
            </button>
            <button className="btn btn-primary" disabled={!report.entries.length} onClick={() => window.print()}>
              Cetak / PDF
            </button>
          </>
        }
      />
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <button className="btn px-2.5" onClick={() => set('bulan', addMonths(ym, -1))} aria-label="Bulan sebelumnya">
          ‹
        </button>
        <input type="month" className="input" value={ym} onChange={(e) => e.target.value && set('bulan', e.target.value)} aria-label="Bulan" />
        <button className="btn px-2.5" onClick={() => set('bulan', addMonths(ym, 1))} aria-label="Bulan berikutnya">
          ›
        </button>
        <select className="input" value={team?.id ?? ''} onChange={(e) => set('team', e.target.value)} aria-label="Tim">
          <option value="">Semua tim</option>
          {teams.map((x) => (
            <option key={x.id} value={x.id}>
              Tim {x.name}
            </option>
          ))}
        </select>
        <select className="input" value={picked} onChange={(e) => set('pic', e.target.value)} aria-label="Anggota">
          <option value="">Semua anggota</option>
          {[...people]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, login]) => (
              <option key={id} value={id}>
                {login}
              </option>
            ))}
        </select>
      </div>

      {!report.entries.length && !report.days.length ? (
        <p className="card p-6 text-center text-sm text-muted">Belum ada catatan DSM pada {monthLabel(ym)}.</p>
      ) : (
        <div className="space-y-4">
          <dl className="card grid gap-x-6 gap-y-4 px-4 py-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(7.5rem, 1fr))' }}>
            <Stat label="Hari DSM" value={fmtNumber(t.days)} note={t.openDays ? `${t.openDays} hari belum ditutup` : 'semua ditutup'} warn={t.openDays > 0} />
            <Stat label="Task dikerjakan" value={fmtNumber(t.uniqueTasks)} note={`${t.doneTasks} selesai${t.noSpTasks ? ` · ${t.noSpTasks} tanpa SP` : ''}`} />
            <Stat label="Total SP" value={fmtNumber(t.sp)} note={`rata-rata ${fmtNumber(t.avgSp)} SP/hari`} />
            <Stat label="SP tertinggi sehari" value={fmtNumber(t.maxSp)} note={t.maxLogin && t.maxDate ? `${t.maxLogin}, ${fmtDayShort(t.maxDate)}` : '-'} />
            <Stat label="Hari melebihi batas" value={fmtNumber(t.overDays)} note="jumlah PIC-hari" warn={t.overDays > 0} />
            <Stat label="Kendala" value={fmtNumber(t.blockers)} note={`${report.blockers.filter((b) => b.resolved).length} sudah selesai`} />
            <Stat label="Task Rejected" value={fmtNumber(t.rejectedTasks)} note={`${fmtNumber(t.rejectedSp)} SP, tidak masuk KPI`} />
          </dl>
          <p className="text-xs text-muted">
            Laporan memakai tanggal DSM, sedangkan Overview memakai Month/Years project, jadi angkanya bisa berbeda. Task Rejected ikut di laporan ini tetapi tidak dihitung di KPI. Task bersama dihitung penuh untuk
            tiap PIC dan sekali untuk tim.
          </p>
          <Matrix r={report} />
          <PicTable r={report} />
          <DayTable r={report} />
          <Blockers r={report} />
          <Detail r={report} rejectedIds={rejectedIds} />
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      <dd className={`text-xs ${warn ? 'text-warn' : 'text-muted'}`}>{note}</dd>
    </div>
  )
}

/** Tampilkan tanggal terbaru lebih dulu. */
const scrollToEnd = (el: HTMLDivElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth
}

function Section({ title, children, latest, foot }: { title: string; children: React.ReactNode; latest?: boolean; foot?: string }) {
  return (
    <section className="card">
      <h2 className="px-4 pt-3 pb-1 text-sm font-semibold">{title}</h2>
      <div className="overflow-x-auto" ref={latest ? scrollToEnd : undefined}>
        {children}
      </div>
      {foot && <p className="px-4 py-2 text-xs text-muted">{foot}</p>}
    </section>
  )
}

function Matrix({ r }: { r: MonthReport }) {
  return (
    <Section
      key={r.ym}
      latest
      title="Matriks PIC × tanggal (task / SP)"
      foot="I = Izin, S = Sakit, C = Cuti, kosong = belum diisi, ⚠ = melebihi batas SP. Total task = task berbeda, jadi bisa lebih kecil dari jumlah per hari."
    >
      <table className="table dsm-matrix text-xs">
        <thead>
          <tr>
            <th className="sticky left-0 bg-panel">PIC</th>
            {r.dates.map((d) => (
              <th key={d} className="text-center whitespace-nowrap">
                {fmtDayShort(d)}
              </th>
            ))}
            <th className="text-right">Total</th>
            <th className="text-right">Maks</th>
          </tr>
        </thead>
        <tbody>
          {r.pics.map((p) => (
            <tr key={p.memberId}>
              <td className="sticky left-0 bg-panel font-medium">{p.login}</td>
              {r.dates.map((d) => {
                const c = p.cells.get(d)
                if (!c) return <td key={d} className="text-center text-muted" title="Belum diisi" />
                const absent = c.presence && c.presence !== 'present'
                return (
                  <td key={d} className={`text-center whitespace-nowrap tabular-nums ${c.over ? 'bg-warn-soft text-warn' : ''}`} title={`${fmtDay(d)} · batas ${fmtNumber(c.cap)} SP`}>
                    {absent && (
                      <span className="font-semibold" title={PRESENCE_LABEL[c.presence!]}>
                        {PRESENCE_LABEL[c.presence!][0]}
                      </span>
                    )}
                    {(!absent || c.tasks > 0) && ` ${c.tasks} / ${fmtNumber(c.spDone)}`}
                    {c.over && ' ⚠'}
                  </td>
                )
              })}
              <td className="text-right whitespace-nowrap font-semibold tabular-nums">
                {p.uniqueTasks} / {fmtNumber(p.sp)}
              </td>
              <td className="text-right tabular-nums">{fmtNumber(p.maxSp)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="sticky left-0 bg-panel">Tim</td>
            {r.dates.map((d) => {
              const day = r.days.find((x) => x.date === d)
              return (
                <td key={d} className="text-center whitespace-nowrap tabular-nums">
                  {day && `${day.tasks} / ${fmtNumber(day.sp)}`}
                </td>
              )
            })}
            <td className="text-right whitespace-nowrap tabular-nums">
              {r.total.uniqueTasks} / {fmtNumber(r.total.sp)}
            </td>
            <td />
          </tr>
        </tbody>
      </table>
    </Section>
  )
}

function PicTable({ r }: { r: MonthReport }) {
  return (
    <Section title="Rekap per PIC">
      <table className="table">
        <thead>
          <tr>
            <th>PIC</th>
            <th className="text-right">Hari hadir</th>
            <th className="text-right">Task</th>
            <th className="text-right">Selesai</th>
            <th className="text-right">Total SP</th>
            <th className="text-right">SP/hari</th>
            <th className="text-right">SP tertinggi sehari</th>
            <th className="text-right">Utilisasi</th>
            <th className="text-right">Hari &gt; batas</th>
            <th className="text-right">Kendala</th>
          </tr>
        </thead>
        <tbody>
          {r.pics.map((p) => (
            <tr key={p.memberId} className="tabular-nums">
              <td>{p.login}</td>
              <td className="text-right">{p.presentDays}</td>
              <td className="text-right">{p.uniqueTasks}</td>
              <td className="text-right">{p.doneTasks}</td>
              <td className="text-right font-semibold">
                {fmtNumber(p.sp)}
                {p.rejectedSp > 0 && <div className="text-xs font-normal text-muted">termasuk {fmtNumber(p.rejectedSp)} SP Rejected</div>}
              </td>
              <td className="text-right">{fmtNumber(p.avgSp)}</td>
              <td className="text-right">
                {fmtNumber(p.maxSp)}
                {p.maxDate && <div className="text-xs text-muted">{fmtDayShort(p.maxDate)}</div>}
              </td>
              <td className="text-right">{pct(p.utilization)}</td>
              <td className={`text-right ${p.overDays ? 'text-warn' : ''}`}>{p.overDays}</td>
              <td className="text-right">{p.blockers}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}

function DayTable({ r }: { r: MonthReport }) {
  return (
    <Section title="Rekap per hari (tim)">
      <table className="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th className="text-right">PIC hadir</th>
            <th className="text-right">Total task</th>
            <th className="text-right">Selesai</th>
            <th className="text-right">Total SP</th>
            <th className="text-right">SP PIC tertinggi</th>
            <th className="text-right">PIC &gt; batas</th>
          </tr>
        </thead>
        <tbody>
          {r.days.map((d) => (
            <tr key={d.date} className="tabular-nums">
              <td>
                <Link className="text-accent-ink hover:underline" to={`/dsm?tgl=${d.date}`}>
                  {fmtDay(d.date)}
                </Link>
                {!d.closed && <span className="badge ml-2 bg-warn-soft text-warn">belum ditutup</span>}
              </td>
              <td className="text-right">{d.present}</td>
              <td className="text-right">{d.tasks}</td>
              <td className="text-right">{d.done}</td>
              <td className="text-right font-semibold">{fmtNumber(d.sp)}</td>
              <td className="text-right">
                {fmtNumber(d.maxPicSp)} {d.maxPicLogin && <span className="text-xs text-muted">{d.maxPicLogin}</span>}
              </td>
              <td className={`text-right ${d.over ? 'text-warn' : ''}`}>{d.over}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}

function Blockers({ r }: { r: MonthReport }) {
  if (!r.blockers.length) return null
  return (
    <Section title={`Kendala (${r.blockers.length})`}>
      <table className="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>PIC</th>
            <th>Task</th>
            <th>Catatan</th>
            <th>Keadaan</th>
          </tr>
        </thead>
        <tbody>
          {r.blockers.map(({ entry: e, resolved }) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap">{fmtDay(e.date)}</td>
              <td>{e.memberLogin}</td>
              <td>{titleOf(e)}</td>
              <td>{e.note || '-'}</td>
              <td className={resolved ? 'text-good' : 'text-warn'}>{resolved ? 'Task selesai' : 'Belum selesai'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}

function Detail({ r, rejectedIds }: { r: MonthReport; rejectedIds: Set<string> }) {
  return (
    <Section title="Rincian harian per PIC">
      {r.pics.filter((p) => p.cells.size > 0).map((p) => (
        <details key={p.memberId} open={r.pics.length === 1} className="border-t border-line">
          <summary className="cursor-pointer px-4 py-2 font-medium">
            {p.login}{' '}
            <span className="text-sm font-normal text-muted">
              {p.uniqueTasks} task · {fmtNumber(p.sp)} SP
            </span>
          </summary>
          <table className="table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Kategori</th>
                <th>Hasil</th>
                <th className="text-right">SP dikerjakan</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {[...p.cells].map(([date, c]) => (
                <DetailDay key={date} title={`${fmtDay(date)} — ${c.presence !== 'present' && c.presence ? `${PRESENCE_LABEL[c.presence]} · ` : ''}${c.tasks} task · ${fmtNumber(c.spDone)} SP${c.over ? ` ⚠ > ${fmtNumber(c.cap)}` : ''}`} over={c.over} list={r.entries.filter((e) => e.memberId === p.memberId && e.date === date)} rejectedIds={rejectedIds} />
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </Section>
  )
}

function DetailDay({ title, over, list, rejectedIds }: { title: string; over: boolean; list: DsmEntry[]; rejectedIds: Set<string> }) {
  return (
    <>
      <tr className="bg-canvas">
        <td colSpan={5} className={`text-xs font-semibold ${over ? 'text-warn' : ''}`}>
          {title}
        </td>
      </tr>
      {list.map((e) => (
        <tr key={e.id}>
          <td>
            {e.snapshot?.url ? (
              <a href={e.snapshot.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
                {titleOf(e)}
              </a>
            ) : (
              titleOf(e)
            )}
            {e.snapshot && <span className="text-xs text-muted"> {taskRef(e.snapshot.number, e.snapshot.url)}</span>}
            {e.workItemId && rejectedIds.has(e.workItemId) && <span className="badge ml-1 bg-bad-soft text-bad">Rejected</span>}
          </td>
          <td className="text-xs whitespace-nowrap">{e.workItemId ? (e.snapshot?.category ?? '-') : 'Kegiatan lain'}</td>
          <td className="text-xs">{RESULT_LABEL[e.result]}</td>
          <td className="text-right text-xs tabular-nums">{!e.workItemId ? '-' : e.snapshot?.sp == null ? 'tanpa SP' : `${fmtNumber(e.spDone)} / ${fmtNumber(e.snapshot.sp)}`}</td>
          <td className="text-xs">{e.note}</td>
        </tr>
      ))}
    </>
  )
}

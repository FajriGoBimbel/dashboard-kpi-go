import { useState } from 'react'
import { addMonths, monthEnd, monthsBetween } from '../../domain/period'
import { MASTER_SEED } from '../../domain/storyPoint'
import { defaultRange, periodLabel, useFilters } from '../filters'
import { fmtDate } from '../format'
import { useIterations, useMembers, useProjects, useTeams } from '../hooks'
import { Icon } from './Icon'
import { MultiSelect } from './MultiSelect'

/** Pindah periode per bulan; rentang beberapa bulan digeser sepanjang rentangnya. */
function MonthStepper() {
  const { filters, update } = useFilters()
  const from = filters.from.slice(0, 7)
  const to = filters.to.slice(0, 7)
  const span = monthsBetween(from, to) + 1
  const now = defaultRange()
  const shift = (n: number) => update({ from: `${addMonths(from, n * span)}-01`, to: monthEnd(addMonths(to, n * span)) })
  const isNow = filters.from === now.from && filters.to === now.to

  return (
    <div>
      <span className="label">Periode</span>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex">
          <button className="btn rounded-r-none px-2" onClick={() => shift(-1)} aria-label="Periode sebelumnya">
            <Icon name="left" className="h-5 w-4" />
          </button>
          {span === 1 ? (
            <input
              type="month"
              aria-label="Bulan"
              className="input w-44 rounded-none border-x-0 border-line"
              value={from}
              onChange={(e) => e.target.value && update({ from: `${e.target.value}-01`, to: monthEnd(e.target.value) })}
            />
          ) : (
            <span className="input rounded-none border-x-0 border-line whitespace-nowrap">
              {periodLabel(filters.from, filters.to) ?? `${fmtDate(filters.from)} – ${fmtDate(filters.to)}`}
            </span>
          )}
          <button className="btn rounded-l-none px-2" onClick={() => shift(1)} aria-label="Periode berikutnya">
            <Icon name="right" className="h-5 w-4" />
          </button>
        </div>
        {!isNow && (
          <button className="text-sm text-accent-ink hover:underline" onClick={() => update({ from: null, to: null })}>
            Bulan ini
          </button>
        )}
      </div>
    </div>
  )
}

/** Filter global: periode, tim, anggota, status; sisanya di "Filter lain" (FR-07). */
export function FilterBar({ showDates = true }: { showDates?: boolean }) {
  const { filters, update, rangeClamped } = useFilters()
  const [more, setMore] = useState(false)
  const projects = useProjects()
  const iterations = useIterations()
  const teams = useTeams()
  const members = useMembers()
  const visibleIterations = filters.projectIds.length ? iterations.filter((i) => filters.projectIds.includes(i.projectId)) : iterations
  const pTitle = new Map(projects.map((p) => [p.id, p.title]))
  // Opsi anggota mengikuti tim yang dipilih.
  const teamIds = (teamId: string | null) => (teamId ? new Set(teams.find((t) => t.id === teamId)?.memberIds ?? []) : null)
  const inTeam = teamIds(filters.teamId)
  const visibleMembers = inTeam ? members.filter((m) => inTeam.has(m.id)) : members
  // Opsi Status persis seperti di project (urutan field Status), digabung bila banyak project.
  const statusOptions = [
    ...new Set((filters.projectIds.length ? projects.filter((p) => filters.projectIds.includes(p.id)) : projects).flatMap((p) => p.statusOptions)),
  ].map((s) => ({ id: s, label: s }))

  const hidden = [filters.projectIds.length, filters.iterationId, filters.categories.length].filter(Boolean).length
  const active = hidden > 0 || !!filters.teamId || filters.memberIds.length > 0 || filters.statuses.length > 0

  return (
    <section className="card no-print p-3" aria-label="Filter">
      <div className="flex flex-wrap items-end gap-3 [&_.btn]:h-9 [&_.input]:h-9">
        {showDates && <MonthStepper />}
        <div className="w-40 max-sm:w-full">
          <label className="label" htmlFor="f-team">
            Tim
          </label>
          <select
            id="f-team"
            className="input w-full"
            value={filters.teamId ?? ''}
            onChange={(e) => {
              const team = e.target.value || null
              const keep = teamIds(team)
              update({ team, member: keep ? filters.memberIds.filter((id) => keep.has(id)) : filters.memberIds })
            }}
          >
            <option value="">Semua tim</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-48 max-sm:w-full">
          <label className="label" htmlFor="f-member">
            Anggota
          </label>
          <MultiSelect
            id="f-member"
            options={visibleMembers.map((m) => ({ id: m.id, label: m.login, search: m.name ?? '', hint: m.isActive ? undefined : '(nonaktif)' }))}
            value={filters.memberIds}
            onChange={(ids) => update({ member: ids })}
            allLabel="Semua anggota"
            unit="anggota"
          />
        </div>
        <div className="w-44 max-sm:w-full">
          <label className="label" htmlFor="f-status">
            Status
          </label>
          <MultiSelect id="f-status" options={statusOptions} value={filters.statuses} onChange={(v) => update({ status: v })} allLabel="Semua status" unit="status" />
        </div>
        <button className="btn" aria-expanded={more} aria-controls="filter-lain" onClick={() => setMore(!more)}>
          <Icon name="filter" className="h-4 w-4" />
          Filter lain
          {hidden > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent">{hidden}</span>}
        </button>
        {active && (
          <button
            className="py-1.5 text-sm text-accent-ink hover:underline"
            onClick={() => update({ project: null, iteration: null, team: null, member: null, category: null, status: null })}
          >
            Hapus filter
          </button>
        )}
      </div>

      {more && (
        <div id="filter-lain" className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3 md:grid-cols-5">
          <div>
            <label className="label" htmlFor="f-project">
              Project
            </label>
            <select
              id="f-project"
              className="input w-full"
              value={filters.projectIds[0] ?? ''}
              onChange={(e) => update({ project: e.target.value || null, iteration: null })}
            >
              <option value="">Semua project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-iter">
              Iterasi / Sprint
            </label>
            <select id="f-iter" className="input w-full" value={filters.iterationId ?? ''} onChange={(e) => update({ iteration: e.target.value || null })}>
              <option value="">Semua</option>
              {visibleIterations.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                  {projects.length > 1 ? ` (${pTitle.get(i.projectId) ?? ''})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-cat">
              Kategori task
            </label>
            <select id="f-cat" className="input w-full" value={filters.categories[0] ?? ''} onChange={(e) => update({ category: e.target.value || null })}>
              <option value="">Semua kategori</option>
              {MASTER_SEED.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.emoji} {c.label}
                </option>
              ))}
            </select>
          </div>
          {showDates && (
            <>
              <div>
                <label className="label" htmlFor="f-from">
                  Bulan dari
                </label>
                <input
                  id="f-from"
                  type="month"
                  className="input w-full"
                  value={filters.from.slice(0, 7)}
                  max={filters.to.slice(0, 7)}
                  onChange={(e) => e.target.value && update({ from: `${e.target.value}-01`, to: filters.to })}
                />
              </div>
              <div>
                <label className="label" htmlFor="f-to">
                  Bulan sampai
                </label>
                <input
                  id="f-to"
                  type="month"
                  className="input w-full"
                  value={filters.to.slice(0, 7)}
                  min={filters.from.slice(0, 7)}
                  onChange={(e) => e.target.value && update({ from: filters.from, to: monthEnd(e.target.value) })}
                />
              </div>
            </>
          )}
        </div>
      )}
      {rangeClamped && <p className="mt-2 text-xs text-warn">Rentang tanggal dibatasi maksimum 12 bulan; tanggal awal disesuaikan.</p>}
    </section>
  )
}

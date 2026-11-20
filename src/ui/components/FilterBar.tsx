import { MASTER_SEED } from '../../domain/storyPoint'
import { useFilters } from '../filters'
import { useIterations, useLabels, useMembers, useProjects, useTeams } from '../hooks'

/** Filter global: project, iterasi, tim, anggota, kategori, label, rentang tanggal (FR-07). */
export function FilterBar({ showDates = true }: { showDates?: boolean }) {
  const { filters, update, rangeClamped } = useFilters()
  const projects = useProjects()
  const iterations = useIterations()
  const teams = useTeams()
  const members = useMembers()
  const labels = useLabels()
  const visibleIterations = filters.projectIds.length ? iterations.filter((i) => filters.projectIds.includes(i.projectId)) : iterations
  const pTitle = new Map(projects.map((p) => [p.id, p.title]))

  return (
    <section className="card no-print p-3" aria-label="Filter">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <div>
          <label className="label" htmlFor="f-project">Project</label>
          <select id="f-project" className="input w-full" value={filters.projectIds[0] ?? ''} onChange={(e) => update({ project: e.target.value || null, iteration: null })}>
            <option value="">Semua project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-iter">Iterasi / Sprint</label>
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
          <label className="label" htmlFor="f-team">Tim</label>
          <select id="f-team" className="input w-full" value={filters.teamId ?? ''} onChange={(e) => update({ team: e.target.value || null })}>
            <option value="">Semua tim</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-member">Anggota</label>
          <select id="f-member" className="input w-full" value={filters.memberId ?? ''} onChange={(e) => update({ member: e.target.value || null })}>
            <option value="">Semua anggota</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.login}
                {m.isActive ? '' : ' (nonaktif)'}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-cat">Kategori task</label>
          <select id="f-cat" className="input w-full" value={filters.categories[0] ?? ''} onChange={(e) => update({ category: e.target.value || null })}>
            <option value="">Semua kategori</option>
            {MASTER_SEED.map((c) => (
              <option key={c.key} value={c.key}>
                {c.emoji} {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-label">Label</label>
          <select id="f-label" className="input w-full" value={filters.labels[0] ?? ''} onChange={(e) => update({ label: e.target.value || null })}>
            <option value="">Semua label</option>
            {labels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {showDates && (
          <>
            <div>
              <label className="label" htmlFor="f-from">Dari</label>
              <input id="f-from" type="date" className="input w-full" value={filters.from} max={filters.to} onChange={(e) => update({ from: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="f-to">Sampai</label>
              <input id="f-to" type="date" className="input w-full" value={filters.to} min={filters.from} onChange={(e) => update({ to: e.target.value })} />
            </div>
          </>
        )}
      </div>
      {rangeClamped && <p className="mt-2 text-xs text-warn">Rentang tanggal dibatasi maksimum 12 bulan; tanggal awal disesuaikan.</p>}
    </section>
  )
}

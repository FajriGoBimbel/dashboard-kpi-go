import { monthEnd } from "../../domain/period";
import { MASTER_SEED } from "../../domain/storyPoint";
import { useFilters } from "../filters";
import { MultiSelect } from "./MultiSelect";
import { useIterations, useMembers, useProjects, useTeams } from "../hooks";

/** Filter global: project, iterasi, tim, anggota, kategori, label, rentang tanggal (FR-07). */
export function FilterBar({ showDates = true }: { showDates?: boolean }) {
  const { filters, update, rangeClamped } = useFilters();
  const projects = useProjects();
  const iterations = useIterations();
  const teams = useTeams();
  const members = useMembers();
  const visibleIterations = filters.projectIds.length
    ? iterations.filter((i) => filters.projectIds.includes(i.projectId))
    : iterations;
  const pTitle = new Map(projects.map((p) => [p.id, p.title]));
  // Opsi anggota mengikuti tim yang dipilih.
  const teamIds = (teamId: string | null) =>
    teamId
      ? new Set(teams.find((t) => t.id === teamId)?.memberIds ?? [])
      : null;
  const inTeam = teamIds(filters.teamId);
  const visibleMembers = inTeam
    ? members.filter((m) => inTeam.has(m.id))
    : members;
  // Opsi Status persis seperti di project (urutan field Status), digabung bila banyak project.
  const statusOptions = [
    ...new Set(
      (filters.projectIds.length
        ? projects.filter((p) => filters.projectIds.includes(p.id))
        : projects
      ).flatMap((p) => p.statusOptions),
    ),
  ].map((s) => ({ id: s, label: s }));

  return (
    <section className="card no-print p-3" aria-label="Filter">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <div>
          <label className="label" htmlFor="f-project">
            Project
          </label>
          <select
            id="f-project"
            className="input w-full"
            value={filters.projectIds[0] ?? ""}
            onChange={(e) =>
              update({ project: e.target.value || null, iteration: null })
            }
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
          <select
            id="f-iter"
            className="input w-full"
            value={filters.iterationId ?? ""}
            onChange={(e) => update({ iteration: e.target.value || null })}
          >
            <option value="">Semua</option>
            {visibleIterations.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
                {projects.length > 1
                  ? ` (${pTitle.get(i.projectId) ?? ""})`
                  : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-team">
            Tim
          </label>
          <select
            id="f-team"
            className="input w-full"
            value={filters.teamId ?? ""}
            onChange={(e) => {
              const team = e.target.value || null;
              const keep = teamIds(team);
              update({
                team,
                member: keep
                  ? filters.memberIds.filter((id) => keep.has(id))
                  : filters.memberIds,
              });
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
        <div>
          <label className="label" htmlFor="f-member">
            Anggota
          </label>
          <MultiSelect
            id="f-member"
            options={visibleMembers.map((m) => ({
              id: m.id,
              label: m.login,
              search: m.name ?? "",
              hint: m.isActive ? undefined : "(nonaktif)",
            }))}
            value={filters.memberIds}
            onChange={(ids) => update({ member: ids })}
            allLabel="Semua anggota"
            unit="anggota"
          />
        </div>
        <div>
          <label className="label" htmlFor="f-cat">
            Kategori task
          </label>
          <select
            id="f-cat"
            className="input w-full"
            value={filters.categories[0] ?? ""}
            onChange={(e) => update({ category: e.target.value || null })}
          >
            <option value="">Semua kategori</option>
            {MASTER_SEED.map((c) => (
              <option key={c.key} value={c.key}>
                {c.emoji} {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-status">
            Status
          </label>
          <MultiSelect
            id="f-status"
            options={statusOptions}
            value={filters.statuses}
            onChange={(v) => update({ status: v })}
            allLabel="Semua status"
            unit="status"
          />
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
                onChange={(e) =>
                  e.target.value && update({ from: `${e.target.value}-01` })
                }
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
                onChange={(e) =>
                  e.target.value && update({ to: monthEnd(e.target.value) })
                }
              />
            </div>
          </>
        )}
      </div>
      {rangeClamped && (
        <p className="mt-2 text-xs text-warn">
          Rentang tanggal dibatasi maksimum 12 bulan; tanggal awal disesuaikan.
        </p>
      )}
    </section>
  );
}

import type { AppConfig } from '../config/env'
import type { Member, PrReview, StoryPointMaster, WorkItem } from '../db/types'
import { periodMonthOf } from '../domain/period'
import { computeStoryPoints } from '../domain/storyPoint'
import type { GhContent, GhFieldValue, GhProjectItem, GhUser } from './queries'

const sameName = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()

function fieldValue(values: (GhFieldValue | null)[], fieldName: string): GhFieldValue | undefined {
  return values.find((v): v is GhFieldValue => !!v && sameName(v.field?.name, fieldName))
}

function parseHours(v: GhFieldValue | undefined): number | null | undefined {
  if (!v) return null
  if (typeof v.number === 'number') return v.number
  // Bila field estimasi bertipe teks/single select ("1.5", "2 jam"), coba parse.
  const s = v.text ?? v.name
  if (s === undefined) return null
  const n = Number(s.replace(',', '.').replace(/[^\d.-]/g, ''))
  return s.trim() === '' ? null : Number.isFinite(n) && /\d/.test(s) ? n : NaN
}

function stringValue(v: GhFieldValue | undefined): string | null {
  const s = v?.name ?? v?.text
  return s && s.trim() ? s.trim() : null
}

const numberText = (v: GhFieldValue | undefined) => (typeof v?.number === 'number' ? String(v.number) : null)

export interface MappedItem {
  item: WorkItem
  reviews: PrReview[]
  members: Member[]
}

function toMember(u: GhUser): Member {
  return { id: u.id, login: u.login, name: u.name ?? null, avatarUrl: u.avatarUrl ?? null, isActive: true }
}

function mapState(c: GhContent | null): WorkItem['state'] {
  if (!c || c.__typename === 'DraftIssue') return 'open'
  if (c.mergedAt || c.state === 'MERGED') return 'merged'
  return c.state === 'CLOSED' ? 'closed' : 'open'
}

function mapReviewState(s: string): PrReview['state'] {
  switch (s) {
    case 'APPROVED':
      return 'approved'
    case 'CHANGES_REQUESTED':
      return 'changes_requested'
    case 'DISMISSED':
      return 'dismissed'
    case 'PENDING':
      return 'pending'
    default:
      return 'commented'
  }
}

/** Ubah item project GitHub menjadi WorkItem + review + anggota, termasuk perhitungan SP (FR-12). */
export function mapProjectItem(
  gh: GhProjectItem,
  projectId: string,
  fields: AppConfig['fields'],
  master: Map<string, StoryPointMaster>,
  runId: string,
): MappedItem | null {
  if (gh.type === 'REDACTED') return null
  const c = gh.content
  const values = gh.fieldValues?.nodes ?? []

  const status = stringValue(fieldValue(values, fields.status))
  const rawCategory = stringValue(fieldValue(values, fields.category))
  const rawLevel = stringValue(fieldValue(values, fields.level))
  const estimate = parseHours(fieldValue(values, fields.estimateHours))
  const due = fieldValue(values, fields.dueDate)?.date ?? null
  const iteration = values.find((v): v is GhFieldValue => !!v && v.__typename === 'ProjectV2ItemFieldIterationValue')

  const sp = computeStoryPoints({ rawCategory, rawLevel, estimateHours: estimate }, master)

  const assignees = (c?.assignees?.nodes ?? []).filter((u): u is GhUser => !!u)
  const members = assignees.map(toMember)

  const reviews: PrReview[] = []
  if (c?.__typename === 'PullRequest') {
    for (const r of c.reviews?.nodes ?? []) {
      if (!r || !r.submittedAt) continue
      const isUser = r.author?.__typename === 'User' && r.author.id
      if (isUser && r.author) members.push(toMember(r.author as GhUser))
      reviews.push({
        id: r.id,
        workItemId: gh.id,
        reviewerId: isUser ? r.author!.id! : null,
        state: mapReviewState(r.state),
        submittedAt: r.submittedAt,
      })
    }
  }

  const type: WorkItem['type'] = gh.type === 'PULL_REQUEST' ? 'pull_request' : gh.type === 'ISSUE' ? 'issue' : 'draft_issue'
  const readyAt = c?.readyEvents?.nodes?.find((n) => n?.createdAt)?.createdAt ?? null

  const item: WorkItem = {
    id: gh.id,
    projectId,
    iterationId: iteration?.iterationId ?? null,
    spMasterId: sp.spMasterId,
    type,
    number: c?.number ?? null,
    title: c?.title ?? '(tanpa judul)',
    url: c?.url ?? null,
    state: mapState(c),
    currentStatus: status,
    rawCategory,
    rawLevel,
    taskCategory: sp.taskCategory,
    level: sp.level,
    estimateHours: sp.estimateHours,
    spBase: sp.spBase,
    storyPoints: sp.storyPoints,
    spStatus: sp.spStatus,
    spMissing: sp.spMissing,
    dueDate: due,
    githubCreatedAt: c?.createdAt ?? gh.createdAt,
    // updatedAt item project berubah saat field (mis. Status) diubah: dipakai sebagai perkiraan waktu transisi.
    githubUpdatedAt: maxIso(gh.updatedAt, c?.updatedAt),
    closedAt: c?.closedAt ?? null,
    mergedAt: c?.mergedAt ?? null,
    // PR non-draft tanpa event ready_for_review dianggap siap sejak dibuat.
    readyForReviewAt: type === 'pull_request' ? (readyAt ?? (c?.isDraft ? null : (c?.createdAt ?? null))) : null,
    isDraftPr: !!c?.isDraft,
    reopenCount: c?.timelineItems?.totalCount ?? c?.reopenEvents?.totalCount ?? 0,
    assigneeIds: assignees.map((a) => a.id),
    labels: (c?.labels?.nodes ?? []).filter((l): l is { name: string } => !!l).map((l) => l.name),
    isDeleted: 0,
    isArchived: gh.isArchived,
    lastSeenRunId: runId,
    periodMonth: periodMonthOf(stringValue(fieldValue(values, fields.month)), stringValue(fieldValue(values, fields.year)) ?? numberText(fieldValue(values, fields.year))),
  }
  return { item, reviews, members }
}

function maxIso(a: string, b: string | undefined): string {
  return b && b > a ? b : a
}


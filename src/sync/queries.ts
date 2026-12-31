// Query GraphQL GitHub Projects v2 (PRD §5.2). Field kustom dibaca lewat nama (ENV).

const RATE = 'rateLimit { cost limit remaining resetAt }'

export const VIEWER_ORG_QUERY = /* GraphQL */ `
  query ValidateOrg($org: String!) {
    viewer { login }
    organization(login: $org) { id login }
    ${RATE}
  }
`

export const ORG_MEMBERS_QUERY = /* GraphQL */ `
  query OrgMembers($org: String!, $after: String) {
    organization(login: $org) {
      membersWithRole(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id login name avatarUrl }
      }
    }
    ${RATE}
  }
`

const ITER = 'id title startDate duration'

export const PROJECT_META_QUERY = /* GraphQL */ `
  query ProjectMeta($org: String!, $number: Int!) {
    organization(login: $org) {
      projectV2(number: $number) {
        id number title url
        items(first: 1) { totalCount }
        fields(first: 50) {
          nodes {
            __typename
            ... on ProjectV2FieldCommon { id name dataType }
            ... on ProjectV2SingleSelectField { options { id name } }
            ... on ProjectV2IterationField {
              configuration {
                iterations { ${ITER} }
                completedIterations { ${ITER} }
              }
            }
          }
        }
      }
    }
    ${RATE}
  }
`

const USER = 'id login name avatarUrl'
const FIELD_NAME = 'field { ... on ProjectV2FieldCommon { name } }'
// Riwayat assign + perubahan Status project (untuk jam pengerjaan & detail task).
const EVENTS = `events: timelineItems(first: 100, itemTypes: [ASSIGNED_EVENT, UNASSIGNED_EVENT, PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]) {
  nodes {
    __typename
    ... on AssignedEvent { createdAt actor { login } assignee { ... on User { login } } }
    ... on UnassignedEvent { createdAt actor { login } assignee { ... on User { login } } }
    ... on ProjectV2ItemStatusChangedEvent { createdAt actor { login } previousStatus status project { id } }
  }
}`

export const PROJECT_ITEMS_QUERY = /* GraphQL */ `
  query ProjectItems($projectId: ID!, $after: String, $pageSize: Int!) {
    node(id: $projectId) {
      ... on ProjectV2 {
        items(first: $pageSize, after: $after) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes {
            id type isArchived createdAt updatedAt
            fieldValues(first: 50) {
              nodes {
                __typename
                ... on ProjectV2ItemFieldSingleSelectValue { name ${FIELD_NAME} }
                ... on ProjectV2ItemFieldNumberValue { number ${FIELD_NAME} }
                ... on ProjectV2ItemFieldDateValue { date ${FIELD_NAME} }
                ... on ProjectV2ItemFieldTextValue { text ${FIELD_NAME} }
                ... on ProjectV2ItemFieldIterationValue { iterationId title startDate duration ${FIELD_NAME} }
              }
            }
            content {
              __typename
              ... on DraftIssue {
                id title createdAt updatedAt
                assignees(first: 10) { nodes { ${USER} } }
              }
              ... on Issue {
                id number title url state createdAt updatedAt closedAt
                assignees(first: 10) { nodes { ${USER} } }
                labels(first: 20) { nodes { name } }
              }
              ... on PullRequest {
                id number title url state isDraft createdAt updatedAt closedAt mergedAt
                assignees(first: 10) { nodes { ${USER} } }
                labels(first: 20) { nodes { name } }
                reviews(first: 30) {
                  nodes {
                    id state submittedAt
                    author { __typename login ... on User { id name avatarUrl } }
                  }
                }
              }
            }
          }
        }
      }
    }
    ${RATE}
  }
`

/**
 * Timeline sengaja TIDAK diambil di PROJECT_ITEMS_QUERY: untuk 100 item sekaligus GitHub bisa memotong
 * timeline tanpa error (`totalCount` ikut salah), tergantung token. Ambil per kelompok kecil.
 */
export const TIMELINE_BATCH = 20

export const ITEM_TIMELINES_QUERY = /* GraphQL */ `
  query ItemTimelines($ids: [ID!]!) {
    nodes(ids: $ids) {
      __typename
      ... on Issue {
        id
        reopenEvents: timelineItems(itemTypes: [REOPENED_EVENT]) { totalCount }
        ${EVENTS}
      }
      ... on PullRequest {
        id
        readyEvents: timelineItems(itemTypes: [READY_FOR_REVIEW_EVENT], last: 1) {
          nodes { ... on ReadyForReviewEvent { createdAt } }
        }
        reopenEvents: timelineItems(itemTypes: [REOPENED_EVENT]) { totalCount }
        ${EVENTS}
      }
    }
    ${RATE}
  }
`

// ---- Tipe respons (hanya yang dipakai) ----

export interface GhUser {
  id: string
  login: string
  name: string | null
  avatarUrl: string | null
}

export interface GhIteration {
  id: string
  title: string
  startDate: string
  duration: number
}

export interface GhField {
  __typename: string
  id?: string
  name?: string
  dataType?: string
  options?: { id: string; name: string }[]
  configuration?: { iterations: GhIteration[]; completedIterations: GhIteration[] }
}

export interface ProjectMetaResponse {
  organization: {
    projectV2: {
      id: string
      number: number
      title: string
      url: string
      items: { totalCount: number }
      fields: { nodes: (GhField | null)[] }
    } | null
  } | null
}

export interface GhFieldValue {
  __typename: string
  name?: string
  number?: number
  date?: string
  text?: string
  iterationId?: string
  title?: string
  startDate?: string
  duration?: number
  field?: { name?: string } | null
}

export interface GhTimelineEvent {
  __typename: string
  createdAt?: string
  actor?: { login: string } | null
  assignee?: { login?: string } | null
  previousStatus?: string
  status?: string
  project?: { id: string } | null
}

export interface GhContent {
  __typename: 'DraftIssue' | 'Issue' | 'PullRequest'
  id: string
  number?: number
  title: string
  url?: string
  state?: string
  isDraft?: boolean
  createdAt: string
  updatedAt: string
  closedAt?: string | null
  mergedAt?: string | null
  assignees?: { nodes: (GhUser | null)[] }
  labels?: { nodes: ({ name: string } | null)[] }
  reopenEvents?: { totalCount: number }
  readyEvents?: { nodes: ({ createdAt?: string } | null)[] }
  events?: { nodes: (GhTimelineEvent | null)[] }
  reviews?: {
    nodes: ({
      id: string
      state: string
      submittedAt: string | null
      author: ({ __typename: string; login: string } & Partial<GhUser>) | null
    } | null)[]
  }
}

export interface GhProjectItem {
  id: string
  type: 'ISSUE' | 'PULL_REQUEST' | 'DRAFT_ISSUE' | 'REDACTED'
  isArchived: boolean
  createdAt: string
  updatedAt: string
  fieldValues: { nodes: (GhFieldValue | null)[] }
  content: GhContent | null
}

export interface ProjectItemsResponse {
  node: {
    items: {
      totalCount: number
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: (GhProjectItem | null)[]
    }
  } | null
}

export interface ItemTimelinesResponse {
  nodes: (Pick<GhContent, 'id' | 'events' | 'readyEvents' | 'reopenEvents'> | null)[]
}

export interface OrgMembersResponse {
  organization: {
    membersWithRole: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: (GhUser | null)[]
    }
  } | null
}

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

// Permissions
export interface WikiPermissions {
  view: boolean
  edit: boolean
  delete: boolean
  manage: boolean
  // Whether the caller owns the wiki entity. Distinct from `manage`, which can
  // be granted: comment delete authorises on ownership, so `manage` is the
  // wrong test for whether to offer it.
  owner: boolean
}

// Wiki page
// The wiki identity every info response carries. `pages` and `updated` are
// sent only by the class-level list; the entity-level info omits them.
export interface WikiInfo {
  id: string
  name: string
  home: string
  fingerprint?: string
  source?: string
  pages?: number
  updated?: number
  // Pages a schema step moved off a name the app keeps for its own screens,
  // old name to new; sent by the entity-level info.
  moves?: Record<string, string>
}

// The `-/information` answer, in both routing contexts.
export interface InfoResponse {
  entity: boolean
  wiki?: WikiInfo
  wikis?: WikiInfo[]
  permissions?: WikiPermissions
  fingerprint?: string
}

export interface WikiPage {
  id: string
  slug: string
  title: string
  content: string
  author: string
  created: number
  updated: number
  version: number
  tags: string[]
}

export interface PageResponse {
  page: WikiPage
  links?: { missing?: string[] }
  comments?: { count?: number }
}

export interface PageNotFoundResponse {
  error: 'not_found'
  page: string
  // A page deleted at this name, told to those who may edit: its history
  // stays, and a revert from it restores the page.
  deleted?: boolean
}

export interface PageEditResponse {
  id: string
  slug: string
  version: number
  created: boolean
}

export interface NewPageResponse {
  id: string
  slug: string
}

// Revisions
export interface Revision {
  id: string
  title: string
  author: string
  name: string
  created: number
  version: number
  comment: string
}

export interface RevisionDetail extends Revision {
  content: string
}

export interface PageHistoryResponse {
  page: string
  revisions: Revision[]
  total?: number
  limit?: number
  offset?: number
  // Where the next page starts, sent back as `cursor`; null when no page
  // follows
  next?: string | null
  // The page's own version, which on a deleted page is past its newest
  // revision: a delete takes a version and saves no revision
  version?: number
  deleted?: boolean
}

export interface PageRevisionResponse {
  page: string
  revision: RevisionDetail
  // `previous` is the highest version below this one that has a revision,
  // 0 for the first
  version: { current: number; previous?: number }
}

// Recent changes
export interface Change {
  id: string
  slug: string
  title: string
  author: string
  name: string
  created: number
  version: number
  comment: string
}

export interface ChangesResponse {
  changes: Change[]
  total?: number
  limit?: number
  offset?: number
  // Where the next page starts, sent back as `cursor`; null when no page
  // follows
  next?: string | null
}

export interface PageRevertResponse {
  slug: string
  version: number
  reverted: { from: number }
}

export interface PageDeleteResponse {
  ok: boolean
  slug: string
}

// Tags
export interface Tag {
  tag: string
  count: number
}

export interface TagsResponse {
  tags: Tag[]
}

export interface TagPage {
  page: string
  title: string
  updated: number
}

export interface TagPagesResponse {
  tag: string
  pages: TagPage[]
}

export interface TagAddResponse {
  ok: boolean
  added: boolean
}

export interface TagRemoveResponse {
  ok: boolean
}

// Redirects
export interface Redirect {
  source: string
  target: string
  created: number
}

export interface RedirectsResponse {
  redirects: Redirect[]
}

export interface RedirectSetResponse {
  ok: boolean
}

export interface RedirectDeleteResponse {
  ok: boolean
}

// Search
export interface SearchResult {
  page: string
  title: string
  excerpt: string
  updated: number
}

export interface SearchResponse {
  query: string
  results: SearchResult[]
}

// Settings
interface WikiSettings {
  home: string
  source: string
  // The source's name, shown in place of its id.
  name?: string
  gone?: boolean
}

export interface SettingsResponse {
  settings: WikiSettings
}

export interface SettingsSetResponse {
  ok: boolean
}

// Sync

// Attachments
export interface Attachment {
  id: string
  name: string
  size: number
  type: string
  created: number
  caption?: string
}

export interface AttachmentsResponse {
  attachments: Attachment[]
}

export interface AttachmentUploadResponse {
  attachments: Attachment[]
}

export interface AttachmentUpdateResponse {
  attachment: Attachment
}

export interface AttachmentDeleteResponse {
  ok: boolean
}

// Comments
export interface WikiComment {
  id: string
  wiki: string
  page: string
  parent: string
  author: string
  name: string
  body: string
  created: number
  edited: number
  children: WikiComment[]
  attachments: Attachment[]
}

export interface CommentsResponse {
  comments: WikiComment[]
  count: number
  total: number
  truncated: boolean
}

export interface CommentCreateResponse {
  id: string
  wiki: string
  page: string
  parent: string
  author: string
  name: string
  body: string
  created: number
}

export interface CommentEditResponse {
  id: string
  wiki: string
  page: string
  body: string
  edited: number
}

export interface CommentDeleteResponse {
  ok: boolean
}

// Access Control
export interface AccessRule {
  id?: number
  subject: string
  operation: string
  grant: number
  name?: string // Resolved name for display
  owner?: boolean // True if this rule is for the resource owner
}

export interface AccessListResponse {
  rules: AccessRule[]
}

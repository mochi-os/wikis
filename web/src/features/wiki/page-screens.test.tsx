// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState } from 'react'
import type { PageHistoryResponse, Revision } from '@/types/wiki'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EditScreen,
  HistoryScreen,
  RevertScreen,
  RevisionScreen,
} from './page-screens'

type Query = {
  data?: unknown
  isLoading: boolean
  error: unknown
  refetch: () => void
}

const state = vi.hoisted(() => ({
  permissions: {
    view: true,
    edit: true,
    delete: true,
    manage: false,
    owner: false,
  },
  page: undefined as unknown as Query,
  history: undefined as unknown as Query,
  revision: undefined as unknown as Query,
  fetchPageHistory: vi.fn(),
  history_props: [] as Record<string, unknown>[],
  revision_props: [] as Record<string, unknown>[],
  reverted: [] as Record<string, unknown>[],
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}))
vi.mock('@/context/wiki-base-url-context', () => ({
  useWikiBaseURL: () => ({
    baseURL: '/wikis/w1/-/',
    wiki: { id: 'w1', fingerprint: 'f1', name: 'Docs', home: 'home' },
    permissions: state.permissions,
  }),
}))
vi.mock('@/hooks/use-wiki', () => ({
  usePage: () => state.page,
  usePageHistory: () => state.history,
  usePageRevision: () => state.revision,
  fetchPageHistory: state.fetchPageHistory,
  useWikiScope: () => '/wikis/w1/-/',
}))
vi.mock('@/features/wiki/page-history', () => ({
  PageHistory: (props: Record<string, unknown>) => {
    state.history_props.push(props)
    return null
  },
  PageHistorySkeleton: () => null,
}))
vi.mock('@/features/wiki/revision-view', () => ({
  RevisionView: (props: Record<string, unknown>) => {
    state.revision_props.push(props)
    return null
  },
  RevisionViewSkeleton: () => null,
}))
vi.mock('@/features/wiki/revert-page', () => ({
  RevertPage: (props: Record<string, unknown>) => {
    state.reverted.push(props)
    return null
  },
}))
// An editor holding its draft in its own state, as PageEditor does: unmounted,
// the draft is gone.
vi.mock('@/features/wiki/page-editor', () => ({
  PageEditor: () => {
    const [draft, setDraft] = useState('')
    return (
      <textarea
        aria-label='Draft'
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    )
  },
  PageEditorSkeleton: () => null,
}))
vi.mock('@/features/wiki/wiki-route-header', () => ({
  WikiRouteHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))
vi.mock('@/features/wiki/page-comments', () => ({ PageComments: () => null }))
vi.mock('@/features/wiki/attachments-page', () => ({
  AttachmentsPage: () => null,
}))

function revision(version: number): Revision {
  return {
    id: `r${version}`,
    title: `Title ${version}`,
    author: 'a1',
    name: 'Ada',
    created: version,
    version,
    comment: '',
  }
}

const rows = (newest: number, count: number) =>
  Array.from({ length: count }, (_, i) => revision(newest - i))

function settled(data: unknown, error: unknown = null): Query {
  return { data, isLoading: false, error, refetch: vi.fn() }
}

const wrap = (node: React.ReactNode) => (
  <I18nProvider i18n={i18n}>{node}</I18nProvider>
)

const lastHistory = () =>
  state.history_props[state.history_props.length - 1] as {
    revisions: Revision[]
    currentVersion: number
    deleted: boolean
    canRevert: boolean
    hasMore: boolean
    onLoadMore: () => void
  }

beforeEach(() => {
  state.permissions = { ...state.permissions, edit: true }
  state.page = settled({
    page: {
      id: 'p1',
      slug: 'home',
      title: 'Home',
      content: '',
      author: 'a1',
      created: 0,
      updated: 0,
      version: 1,
      tags: [],
    },
  })
  state.history = settled(undefined)
  state.revision = settled(undefined)
  state.fetchPageHistory.mockReset()
  state.history_props = []
  state.revision_props = []
  state.reverted = []
})

// A refresh of the page that fails under an open editor (a dropped
// connection, a lapsed session) leaves the page already read in the query,
// beside the error: the editor stays, with its draft.
describe('Edit screen', () => {
  it('keeps the editor and its draft when a refresh fails', () => {
    const page = state.page.data
    const view = render(wrap(<EditScreen slug='home' wikiId='w1' />))
    fireEvent.change(screen.getByLabelText('Draft'), {
      target: { value: 'Half a sentence' },
    })
    state.page = settled(page, { response: { status: 500 } })
    view.rerender(wrap(<EditScreen slug='home' wikiId='w1' />))
    expect(screen.getByLabelText('Draft')).toHaveValue('Half a sentence')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows the error when there is no page to edit', () => {
    state.page = settled(undefined, { response: { status: 500 } })
    render(wrap(<EditScreen slug='home' wikiId='w1' />))
    expect(screen.queryByLabelText('Draft')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument()
  })
})

describe('History screen', () => {
  const first = (
    answer: Partial<PageHistoryResponse> = {}
  ): PageHistoryResponse => ({
    page: 'home',
    revisions: rows(60, 50),
    total: 60,
    next: '11:r11',
    version: 60,
    deleted: false,
    ...answer,
  })

  it('offers revert to an editor and not to a reader', () => {
    state.history = settled(first())
    const view = render(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().canRevert).toBe(true)
    state.permissions = { ...state.permissions, edit: false }
    view.rerender(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().canRevert).toBe(false)
  })

  it("takes the page's own version as current", () => {
    state.history = settled(first({ version: 61 }))
    render(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().currentVersion).toBe(61)
    expect(lastHistory().deleted).toBe(false)
  })

  // A delete takes a version and saves no revision: the newest revision is
  // the text the delete removed, which must be offered for revert.
  it('takes no version as current on a deleted page', () => {
    state.history = settled(first({ version: 61, deleted: true }))
    render(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().currentVersion).toBe(0)
    expect(lastHistory().deleted).toBe(true)
  })

  it('reads the next page from the cursor the first named', async () => {
    state.history = settled(first())
    state.fetchPageHistory.mockResolvedValue(
      first({ revisions: rows(10, 10), next: null })
    )
    render(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().hasMore).toBe(true)
    await act(async () => lastHistory().onLoadMore())
    expect(state.fetchPageHistory).toHaveBeenCalledWith(
      '/wikis/w1/-/',
      'home',
      50,
      '11:r11'
    )
    expect(lastHistory().revisions).toHaveLength(60)
    expect(lastHistory().hasMore).toBe(false)
  })

  // An edit made while the list is read moves the total, not the cursor: the
  // list ends where the server names no page after it.
  it('offers no more once the server names no page after', () => {
    state.history = settled(first({ total: 500, next: null }))
    render(wrap(<HistoryScreen slug='home' wikiId='w1' />))
    expect(lastHistory().hasMore).toBe(false)
  })
})

describe('Revision screen', () => {
  const answer = {
    page: 'home',
    revision: { ...revision(3), content: 'Text' },
    version: { current: 5, previous: 2 },
  }

  it('offers revert to an editor and not to a reader', () => {
    state.revision = settled(answer)
    const view = render(
      wrap(<RevisionScreen slug='home' version={3} wikiId='w1' />)
    )
    const last = () => state.revision_props[state.revision_props.length - 1]
    expect(last().canRevert).toBe(true)
    state.permissions = { ...state.permissions, edit: false }
    view.rerender(wrap(<RevisionScreen slug='home' version={3} wikiId='w1' />))
    expect(last().canRevert).toBe(false)
  })

  it('says not found, under its header, where there is nothing to read', () => {
    render(wrap(<RevisionScreen slug='' version={3} wikiId='w1' />))
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Not found')).toBeInTheDocument()
  })
})

// A revert takes edit, which the server checks: a reader who reaches the
// revert address is told so rather than offered a revert it refuses.
describe('Revert screen', () => {
  it('offers the revert to an editor', () => {
    render(wrap(<RevertScreen slug='home' version={3} wikiId='w1' />))
    expect(state.reverted).toHaveLength(1)
  })

  it('refuses a reader who may not edit', () => {
    state.permissions = { ...state.permissions, edit: false }
    render(wrap(<RevertScreen slug='home' version={3} wikiId='w1' />))
    expect(state.reverted).toHaveLength(0)
    expect(screen.getByText('Access denied')).toBeInTheDocument()
  })
})

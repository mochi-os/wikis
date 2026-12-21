// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ReactNode } from 'react'
import type { Revision } from '@/types/wiki'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PageHistory } from './page-history'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}))
vi.mock('@mochi/web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mochi/web')>()),
  useFormat: () => ({ formatTimestamp: () => '' }),
  EntityAvatar: () => null,
}))

function revision(version: number, name = 'Ada'): Revision {
  return {
    id: `r${version}`,
    title: `Title ${version}`,
    author: '1AuthorEntityIdentifierThatIsLong',
    name,
    created: 0,
    version,
    comment: '',
  }
}

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => revision(count - i))

function show(props: Partial<Parameters<typeof PageHistory>[0]>) {
  return render(
    <I18nProvider i18n={i18n}>
      <PageHistory slug='home' revisions={[]} currentVersion={1} {...props} />
    </I18nProvider>
  )
}

describe('Page history author', () => {
  it('reads as unknown when the server has no name', () => {
    show({ revisions: [revision(1, '')] })
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('1AuthorEntity')
  })
})

// The history is read fifty revisions at a time; Load more asks for the next
// fifty and the revisions already read stay. Whether another page follows is
// the server's cursor, never a count against the total, which an edit made
// while the list is read moves.
describe('Page history load more', () => {
  it('is offered while the server names a page after', () => {
    const more = vi.fn()
    show({ revisions: rows(100), hasMore: true, onLoadMore: more })
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(more).toHaveBeenCalledTimes(1)
  })

  it('is not offered once the server names none', () => {
    show({ revisions: rows(100), hasMore: false, onLoadMore: vi.fn() })
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('says a later page failed beside the revisions already read, with retry', () => {
    const retry = vi.fn()
    show({
      revisions: rows(50),
      hasMore: true,
      onLoadMore: vi.fn(),
      failure: { response: { status: 500 } },
      retry,
    })
    expect(screen.getByText('Title 50')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

// The revert links, by their icon: the router's Link is a bare anchor here.
const reverts = () => document.querySelectorAll('svg.lucide-rotate-ccw')

// A revert takes edit, which the server checks: a reader without it is
// offered none.
describe('Page history revert', () => {
  it('is offered on every row but the current one to an editor', () => {
    show({ revisions: rows(3), currentVersion: 3, canRevert: true })
    expect(reverts()).toHaveLength(2)
  })

  it('is not offered to a reader who may not edit', () => {
    show({ revisions: rows(3), currentVersion: 3, canRevert: false })
    expect(reverts()).toHaveLength(0)
  })

  // A delete takes a version and saves no revision, so on a deleted page the
  // newest revision is the text the delete removed, the one an editor came
  // to restore.
  it('is offered on every row of a deleted page, the newest too', () => {
    show({
      revisions: rows(3),
      currentVersion: 0,
      deleted: true,
      canRevert: true,
    })
    expect(reverts()).toHaveLength(3)
  })
})

describe('Page history header', () => {
  it('names the current version of a live page', () => {
    show({ revisions: rows(3), currentVersion: 3 })
    expect(document.body.textContent).toContain('current version 3')
  })

  it('says a deleted page is deleted, naming no version', () => {
    show({ revisions: rows(3), currentVersion: 0, deleted: true })
    expect(document.body.textContent).toContain('which has been deleted')
    expect(document.body.textContent).not.toContain('current version')
  })
})

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ReactNode } from 'react'
import type { Change } from '@/types/wiki'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChangesList } from './changes-list'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}))
vi.mock('@mochi/web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mochi/web')>()),
  useFormat: () => ({ formatTimestamp: () => '' }),
  EntityAvatar: () => null,
}))

function change(n: number, name = 'Ada'): Change {
  return {
    id: `c${n}`,
    slug: `page-${n}`,
    title: `Page ${n}`,
    author: '1AuthorEntityIdentifierThatIsLong',
    name,
    created: 0,
    version: n,
    comment: '',
  }
}

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => change(i + 1))

function show(props: Partial<Parameters<typeof ChangesList>[0]>) {
  return render(
    <I18nProvider i18n={i18n}>
      <ChangesList changes={[]} {...props} />
    </I18nProvider>
  )
}

describe('Changes author', () => {
  it('reads as unknown when the server has no name', () => {
    show({ changes: [change(1, '')] })
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('1AuthorEntity')
  })
})

// The changes are read fifty at a time; Load more asks for the next fifty and
// the rows already read stay. Whether another page follows is the server's
// cursor, never a count against the total, which an edit made while the list
// is read moves.
describe('Changes load more', () => {
  it('is offered while the server names a page after', () => {
    const more = vi.fn()
    show({ changes: rows(100), hasMore: true, onLoadMore: more })
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(more).toHaveBeenCalledTimes(1)
  })

  it('is not offered once the server names none', () => {
    show({ changes: rows(100), hasMore: false, onLoadMore: vi.fn() })
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('says a later page failed beside the rows already read, with retry', () => {
    const retry = vi.fn()
    show({
      changes: rows(50),
      hasMore: true,
      onLoadMore: vi.fn(),
      failure: { response: { status: 500 } },
      retry,
    })
    expect(screen.getByText('Page 50')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
//
// Share for a page and for a whole wiki: what each shares, who is offered
// it, and where it sits in the page menu.
import type { ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { useAuthStore } from '@mochi/web'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageActionsMenu, PageMissingMenu } from './page-actions-menu'
import {
  pageAddress,
  usePageShare,
  useWikiShare,
  type ShareTarget,
} from './share'

const state = vi.hoisted(() => ({ post: vi.fn() }))

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}))
vi.mock('@/api/request', async (original) => ({
  ...(await original<typeof import('@/api/request')>()),
  wikisRequest: { post: (url: string, body: unknown) => state.post(url, body) },
}))

const owner = {
  view: true,
  edit: true,
  delete: true,
  manage: true,
  owner: true,
}
const reader = {
  view: true,
  edit: false,
  delete: false,
  manage: false,
  owner: false,
}

beforeEach(() => {
  i18n.load('en', {})
  i18n.activate('en')
  state.post.mockReset()
  useAuthStore.setState({ isAuthenticated: true })
})

afterEach(() => {
  useAuthStore.setState({ isAuthenticated: false })
})

describe('pageAddress', () => {
  it("is the page under its wiki's address here", () => {
    expect(pageAddress('w1', 'recipes')).toBe(
      new URL('/wikis/w1/recipes', window.location.href).href
    )
    expect(pageAddress('w1', 'bread & butter')).toBe(
      new URL('/wikis/w1/bread%20%26%20butter', window.location.href).href
    )
  })

  it('is none for a slug no address can hold', () => {
    expect(pageAddress('w1', '..')).toBeUndefined()
  })
})

function PageShare({ onShare }: { onShare: (share?: ShareTarget) => void }) {
  onShare(usePageShare({ title: 'Recipes', slug: 'recipes' }, 'w1'))
  return null
}

describe('usePageShare', () => {
  it("shares the page's title and its address, which opens the rest", () => {
    let target: ShareTarget | undefined
    render(<PageShare onShare={(share) => (target = share)} />)
    expect(target?.share()).toEqual({
      text: 'Recipes',
      url: new URL('/wikis/w1/recipes', window.location.href).href,
    })
    expect(target?.link).toBeUndefined()
  })

  it('is not offered to an anonymous visitor', () => {
    useAuthStore.setState({ isAuthenticated: false })
    let target: ShareTarget | undefined = { share: () => ({ text: '' }) }
    render(<PageShare onShare={(share) => (target = share)} />)
    expect(target).toBeUndefined()
  })
})

describe('useWikiShare', () => {
  function WikiShare({ onShare }: { onShare: (share?: ShareTarget) => void }) {
    onShare(useWikiShare('w1', 'Docs'))
    return null
  }

  it('shares the name and address, and copies the mochi:// link', async () => {
    state.post.mockResolvedValue({ data: { link: 'mochi://peer/w1' } })
    let target: ShareTarget | undefined
    render(<WikiShare onShare={(share) => (target = share)} />)
    expect(target?.share()).toEqual({
      text: 'Docs',
      url: new URL('/wikis/w1', window.location.href).href,
    })
    expect(await target?.link?.()).toBe('mochi://peer/w1')
    expect(state.post).toHaveBeenCalledWith('w1/-/share', {})
  })
})

describe('Share in the page menu', () => {
  const handlers = {
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onUnsubscribe: vi.fn(),
    onRss: vi.fn(),
    onRevoke: vi.fn(),
  }
  const page: ShareTarget = {
    share: () => ({ text: 'Recipes', url: 'https://example.org/r' }),
  }
  const wiki: ShareTarget = {
    share: () => ({ text: 'Docs', url: 'https://example.org/w' }),
    link: () => Promise.resolve('mochi://peer/w1'),
  }

  function open() {
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Page actions' }),
      { button: 0, pointerType: 'mouse' }
    )
  }

  function menu(
    share: { page?: ShareTarget; wiki?: ShareTarget },
    permissions = owner
  ) {
    render(
      <I18nProvider i18n={i18n}>
        <PageActionsMenu
          slug='recipes'
          wiki='w1'
          permissions={permissions}
          comments={0}
          unsubscribable={false}
          unsubscribing={false}
          share={share}
          {...handlers}
        />
      </I18nProvider>
    )
    open()
    return screen.queryAllByRole('menuitem', { name: 'Share' })
  }

  it('shares the page and the wiki, each from its own section, each a menu of feed, chat and link', async () => {
    const items = menu({ page, wiki })
    expect(items).toHaveLength(2)
    fireEvent.click(items[0])
    expect(
      (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
    ).toEqual(
      expect.arrayContaining(['Post to a feed', 'Send in a chat', 'Copy link'])
    )
  })

  it('offers a reader who manages nothing the page alone', () => {
    expect(menu({ page, wiki }, reader)).toHaveLength(1)
  })

  it('offers no page Share where none is given', () => {
    expect(menu({ wiki })).toHaveLength(1)
    expect(screen.queryByRole('menuitem', { name: 'Link' })).toBeNull()
  })

  it('shares the wiki from a missing page', () => {
    render(
      <I18nProvider i18n={i18n}>
        <PageMissingMenu
          slug='recipes'
          wiki='w1'
          permissions={owner}
          share={wiki}
        />
      </I18nProvider>
    )
    open()
    expect(screen.getAllByRole('menuitem', { name: 'Share' })).toHaveLength(1)
  })
})

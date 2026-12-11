// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

// A link to an attachment names the file and carries no credential: in the
// shell's frame the asset token would ride in a copied link or the address of
// the tab it opened, so a click saves it through the shell instead.
import type { ReactNode } from 'react'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownContent } from './markdown-content'

const shell = vi.hoisted(() => ({
  framed: false,
  downloads: [] as Array<[string, string]>,
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  isInShell: () => shell.framed,
  authenticatedUrl: (url: string) =>
    shell.framed ? `${url}?token=asset-token` : url,
  shellDownload: async (url: string, name: string) => {
    shell.downloads.push([url, name])
    return true
  },
}))

vi.mock('@/context/wiki-base-url-context', () => ({
  useWikiBaseURL: () => ({ baseURL: '/wikis/w1/' }),
}))

function renderAt(body: ReactNode) {
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/$wikiId/$page',
    component: () => <I18nProvider i18n={i18n}>{body}</I18nProvider>,
  })
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/w1/home'] }),
    defaultPreload: false,
  })
  render(<RouterProvider router={router} />)
}

afterEach(() => {
  shell.framed = false
  shell.downloads = []
})

describe('a link to an attachment', () => {
  it('carries no token, and in the shell saves the file through it', async () => {
    shell.framed = true
    renderAt(<MarkdownContent content={'[plan.pdf](attachments/a1)'} />)
    const link = await screen.findByRole('link', { name: 'plan.pdf' })
    expect(link.getAttribute('href')).toBe('/wikis/w1/attachments/a1')
    fireEvent.click(link)
    expect(shell.downloads).toEqual([
      ['/wikis/w1/attachments/a1?token=asset-token', 'plan.pdf'],
    ])
  })

  it('is followed as it stands in a page of its own', async () => {
    renderAt(<MarkdownContent content={'[plan.pdf](attachments/a1)'} />)
    const link = await screen.findByRole('link', { name: 'plan.pdf' })
    expect(link.getAttribute('href')).toBe('/wikis/w1/attachments/a1')
    fireEvent.click(link)
    expect(shell.downloads).toEqual([])
  })
})

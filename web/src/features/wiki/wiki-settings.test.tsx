// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { toast } from '@mochi/web'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WikiBaseURLProvider } from '@/context/wiki-base-url-context'
import { WikiSettings, type WikiSettingsTabId } from './wiki-settings'

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/w1/settings' }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

vi.mock('@mochi/web', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mochi/web')>()
  return {
    ...actual,
    requestHelpers: { ...actual.requestHelpers, get, post },
  }
})

// The replicas tab reads the shell's wiki info; the settings route passes the
// wiki in as a prop, so the context answer is never the one used here.
vi.mock('@/context/wiki-context', () => ({
  useWikiContext: () => ({ info: undefined }),
}))

const permissions = {
  view: true,
  edit: true,
  delete: true,
  manage: true,
  owner: true,
}

function renderTab(tab: WikiSettingsTabId, client = new QueryClient()) {
  const wiki = { id: 'w1', name: 'Docs', home: 'home' }
  return render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <WikiBaseURLProvider
          baseURL='/wikis/w1/-/'
          wiki={wiki}
          permissions={permissions}
        >
          <WikiSettings
            activeTab={tab}
            onTabChange={vi.fn()}
            wiki={wiki}
            permissions={permissions}
          />
        </WikiBaseURLProvider>
      </QueryClientProvider>
    </I18nProvider>
  )
}

// Long enough for a loop to show: each round is one resolved promise and one
// re-render, so a tab that reloads on its own answer makes dozens of calls.
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

function callsTo(endpoint: string) {
  return get.mock.calls.filter(([url]) => url === `/wikis/w1/-/${endpoint}`)
}

describe('WikiSettings tabs load once', () => {
  beforeEach(() => {
    get.mockReset()
    get.mockResolvedValue({})
  })

  it('requests redirects once', async () => {
    get.mockResolvedValue({ redirects: [] })
    renderTab('redirects')
    await screen.findByText('No redirects configured')
    await settle()
    expect(callsTo('redirects')).toHaveLength(1)
  })

  it('requests access rules once', async () => {
    get.mockResolvedValue({ rules: [] })
    renderTab('access')
    await settle()
    expect(callsTo('access')).toHaveLength(1)
  })

  it('requests replicas once', async () => {
    get.mockResolvedValue({ replicas: [] })
    renderTab('replicas')
    await settle()
    expect(callsTo('replicas')).toHaveLength(1)
  })
})

// A wiki's pages are shared one at a time, from a page's menu; the settings
// hold no list of accounts to publish to.
describe('WikiSettings tabs', () => {
  beforeEach(() => {
    get.mockReset()
    get.mockResolvedValue({})
  })

  it('have no Publish to, and ask for none', async () => {
    renderTab('settings')
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Settings',
      'Redirects',
      'Access',
      'Replicas',
    ])
    await settle()
    expect(callsTo('publish')).toHaveLength(0)
  })
})

// A page is held for a while once read; a redirect changes what one held as
// missing shows, so the redirects tab marks the held pages stale.
describe('WikiSettings redirects and held pages', () => {
  const held = ['wiki', '/wikis/w1/-/', 'page', 'old']

  beforeEach(() => {
    get.mockReset()
    post.mockReset().mockResolvedValue({})
    get.mockResolvedValue({
      redirects: [{ source: 'old', target: 'home', created: 1 }],
    })
  })

  function withHeldPage() {
    const client = new QueryClient()
    client.setQueryData(held, { error: 'not_found' })
    return client
  }

  it('marks them stale when a redirect is deleted', async () => {
    const client = withHeldPage()
    renderTab('redirects', client)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete redirect old' })
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(post).toHaveBeenCalled())
    await waitFor(() =>
      expect(client.getQueryState(held)?.isInvalidated).toBe(true)
    )
  })

  it('marks them stale when a redirect is created', async () => {
    const client = withHeldPage()
    renderTab('redirects', client)
    fireEvent.click(await screen.findByRole('button', { name: 'Add redirect' }))
    fireEvent.change(await screen.findByLabelText('Source URL'), {
      target: { value: 'old' },
    })
    fireEvent.change(screen.getByLabelText('Target URL'), {
      target: { value: 'home' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create redirect' }))
    await waitFor(() => expect(post).toHaveBeenCalled())
    await waitFor(() =>
      expect(client.getQueryState(held)?.isInvalidated).toBe(true)
    )
  })
})

// A replica the server could not name reads as unknown wherever it is named,
// never as a cut of its entity id.
describe('WikiSettings replica with no name', () => {
  const id = '1QmZxWvUtSrQpOnMlKjIhGfEdCbA9876543210zyxwvutsrq'

  beforeEach(() => {
    get.mockReset()
    post.mockReset().mockResolvedValue({})
    get.mockResolvedValue({
      replicas: [{ id, name: '', subscribed: 1, seen: 1, synced: 0 }],
    })
  })

  it('is named unknown in the table, the confirmation and the toast', async () => {
    const success = vi.spyOn(toast, 'success')
    renderTab('replicas')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove replica Unknown' })
    )
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('updates to "Unknown"')
    expect(dialog.textContent).not.toContain(id.slice(0, 12))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        'Replica "Unknown" removed',
        undefined
      )
    )
    expect(document.body.textContent).not.toContain(id.slice(0, 12))
  })
})


// A copy whose source wiki was deleted keeps its pages to read; it says the
// source is gone and offers no sync, which the server would refuse.
describe('WikiSettings subscription', () => {
  function settings(value: { source: string; gone?: boolean }) {
    get.mockReset()
    get.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/wikis/w1/-/settings'
          ? { settings: { home: 'home', ...value } }
          : {}
      )
    )
  }

  it('offers a sync while the source is there', async () => {
    settings({ source: 'source1' })
    renderTab('settings')
    expect(await screen.findByRole('button', { name: 'Sync now' })).toBeTruthy()
    expect(screen.queryByText('The source wiki has been deleted.')).toBeNull()
  })

  it('says the source is gone and offers no sync', async () => {
    settings({ source: 'source1', gone: true })
    renderTab('settings')
    expect(
      await screen.findByText('The source wiki has been deleted.')
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull()
  })
})

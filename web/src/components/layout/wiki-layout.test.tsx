// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WikiLayout } from './wiki-layout'

const state = vi.hoisted(() => ({
  /** The wiki saved as the one the app opens on, and All wikis. */
  set: vi.fn(),
  clear: vi.fn(),
  navigate: vi.fn(),
}))

vi.mock('@/hooks/use-wiki-storage', () => ({
  setLastLocation: state.set,
  clearLastLocation: state.clear,
}))
vi.mock('@/hooks/use-wiki-websocket', () => ({ useWikiWebsocket: () => {} }))
vi.mock('@/hooks/use-wiki', () => ({
  useCreateWiki: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/context/wiki-context', () => ({
  WikiProvider: ({ children }: { children: React.ReactNode }) => children,
  useWikiContext: () => ({
    info: {
      entity: false,
      wikis: [
        { id: '1EntityId', fingerprint: 'fp', name: 'Notes', home: 'home' },
        { id: '1OtherId', fingerprint: 'op', name: 'Plans', home: 'start' },
      ],
    },
  }),
}))
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/' }),
  useNavigate: () => state.navigate,
}))
vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  // The sidebar's entries, each a button.
  AuthenticatedLayout: ({
    sidebarData,
  }: {
    sidebarData: {
      navGroups: {
        items: { title: string; onClick?: () => void; onSelect?: () => void }[]
      }[]
    }
  }) => (
    <ul>
      {sidebarData.navGroups
        .flatMap((group) => group.items)
        .map((item) => (
          <li key={item.title}>
            <button type='button' onClick={item.onClick ?? item.onSelect}>
              {item.title}
            </button>
          </li>
        ))}
    </ul>
  ),
  CreateEntityDialog: () => null,
}))

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <WikiLayout />
      </I18nProvider>
    </QueryClientProvider>
  )
}

describe('wikis layout picks', () => {
  beforeEach(() => {
    i18n.loadAndActivate({ locale: 'en', messages: {} })
    state.set.mockClear()
    state.clear.mockClear()
  })

  it('keeps the wiki picked in the sidebar, or All wikis, as what the app opens on', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
    expect(state.set).toHaveBeenLastCalledWith('fp')
    fireEvent.click(screen.getByRole('button', { name: 'All wikis' }))
    expect(state.clear).toHaveBeenCalledTimes(1)
    expect(state.set).toHaveBeenCalledTimes(1)
  })

  it('keeps nothing for the other entries', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Find wikis' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create wiki' }))
    expect(state.set).not.toHaveBeenCalled()
    expect(state.clear).not.toHaveBeenCalled()
  })
})

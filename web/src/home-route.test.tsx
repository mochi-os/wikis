// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ComponentType } from 'react'
import { Route as Index } from '@/routes/_authenticated/index'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  notFound: [] as Record<string, unknown>[],
}))

// The route as its file declares it, with the loader's answer in the test's
// hands: a wiki whose base the router names (a domain or an entity path).
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useLoaderData: () => ({
      entity: true,
      wiki: { id: 'w1', fingerprint: 'abc123def', name: 'Docs', home: 'home' },
      permissions: {
        view: true,
        edit: true,
        delete: true,
        manage: true,
        owner: true,
      },
    }),
  }),
  Link: () => null,
  redirect: vi.fn(),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ invalidate: vi.fn() }),
}))
vi.mock('@/api/request', () => ({
  wikisRequest: { get: vi.fn() },
  isEntityContext: () => true,
  anonymousRefusal: () => false,
}))
vi.mock('@/hooks/use-wiki', () => ({
  usePage: () => ({
    data: { error: 'not_found', deleted: false },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUnsubscribeWiki: () => ({ mutateAsync: vi.fn() }),
  useJoinWiki: () => ({ mutate: vi.fn() }),
  joinWikiWithRetry: vi.fn(),
}))
vi.mock('@/hooks/use-wiki-storage', () => ({
  setLastPage: vi.fn(),
  getLastLocation: vi.fn(),
  clearLastLocation: vi.fn(),
}))
vi.mock('@/hooks/use-rss-copy', () => ({ useRssCopy: () => ({}) }))
vi.mock('@/features/wiki/share', () => ({
  usePageShare: () => ({}),
  useWikiShare: () => ({}),
}))
vi.mock('@/context/wiki-context', () => ({
  usePermissions: () => ({
    view: true,
    edit: true,
    delete: true,
    manage: true,
    owner: true,
  }),
  useWikiContext: () => ({ info: undefined }),
}))
vi.mock('@/context/sidebar-context', () => ({ useSidebarContext: () => ({}) }))
vi.mock('@/features/wiki/wiki-route-header', () => ({
  WikiRouteHeader: () => null,
}))
vi.mock('@/features/wiki/page-view', () => ({
  PageView: () => null,
  PageViewSkeleton: () => null,
  PageNotFound: (props: Record<string, unknown>) => {
    state.notFound.push(props)
    return null
  },
}))

function component(route: unknown): ComponentType {
  return (route as { options: { component: ComponentType } }).options.component
}

// Where the router's base names the wiki, the $wikiId tree does not match
// (wikiRouted), so a missing home page's Create and History links must go
// through the $page routes: given the fingerprint as a wiki segment they
// built /$wikiId/... addresses that render not-found.
describe('Home route of a wiki the router names', () => {
  it('gives the missing home page no wiki segment', () => {
    const Page = component(Index)
    render(
      <I18nProvider i18n={i18n}>
        <Page />
      </I18nProvider>
    )
    expect(state.notFound).not.toHaveLength(0)
    const props = state.notFound[state.notFound.length - 1]
    expect(props.slug).toBe('home')
    expect(props.wikiId).toBeUndefined()
  })
})

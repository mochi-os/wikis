// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ComponentType } from 'react'
import { Route as EntityEdit } from '@/routes/_authenticated/$page/edit'
import { Route as WikiEdit } from '@/routes/_authenticated/$wikiId/$page/edit'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  params: {} as Record<string, string>,
  answer: undefined as unknown,
}))

// The route as its file declares it, with the router's params and navigate
// in the test's hands.
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useParams: () => state.params,
  }),
  redirect: vi.fn(),
  useNavigate: () => state.navigate,
}))
vi.mock('@/hooks/use-wiki', () => ({
  usePage: () => ({
    data: state.answer,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/features/wiki/page-editor', () => ({
  PageEditor: () => null,
  PageEditorSkeleton: () => null,
}))
vi.mock('@/features/wiki/wiki-route-header', () => ({
  WikiRouteHeader: () => null,
}))

function component(route: unknown): ComponentType {
  return (route as { options: { component: ComponentType } }).options.component
}

function show(route: unknown, params: Record<string, string>, slug: string) {
  state.params = params
  state.answer = {
    page: {
      id: 'p1',
      slug,
      title: 'Home',
      content: '',
      author: 'a1',
      created: 0,
      updated: 0,
      version: 1,
      tags: [],
    },
  }
  const Edit = component(route)
  render(
    <I18nProvider i18n={i18n}>
      <Edit />
    </I18nProvider>
  )
}

// The page read follows a redirect, so the editor at a redirect's source holds
// the target. The address moves to the target's slug, as the page view's does,
// so it names the page a save writes.
describe('Edit route reached through a redirect', () => {
  beforeEach(() => state.navigate.mockReset())

  it("moves to the page's own slug in a wiki", () => {
    show(WikiEdit, { wikiId: 'w1', page: 'old' }, 'home')
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$wikiId/$page/edit',
      params: { wikiId: 'w1', page: 'home' },
      replace: true,
    })
  })

  it("moves to the page's own slug at the wiki's own address", () => {
    show(EntityEdit, { page: 'old' }, 'home')
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$page/edit',
      params: { page: 'home' },
      replace: true,
    })
  })

  it('stays at a slug that is the page', () => {
    show(WikiEdit, { wikiId: 'w1', page: 'home' }, 'home')
    show(EntityEdit, { page: 'home' }, 'home')
    expect(state.navigate).not.toHaveBeenCalled()
  })
})

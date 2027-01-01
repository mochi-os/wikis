// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
// TanStack wraps a match in a CatchBoundary only where the route resolves an
// errorComponent, so without this default the only boundary is __root's and a
// page error replaces the sidebar too. RouteError's own behaviour is covered
// in lib/web; what is guarded here is that this app still passes the option.
// main.tsx renders on import, so it is read rather than imported. Vitest runs
// from the package root, so the path is resolved from there.
import { QueryClient } from '@tanstack/react-query'
import { createMemoryHistory, createRouter } from '@tanstack/react-router'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { beforeAll, describe, it, expect, vi } from 'vitest'

// The routing context, as the page's metas and address give it.
const context = vi.hoisted(() => ({
  domain: false,
  fingerprint: null as string | null,
  base: '/wikis/',
}))

vi.mock('@mochi/web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mochi/web')>()),
  isDomainEntityRouting: () => context.domain,
  getEntityFingerprint: () => context.fingerprint,
  getAppBasepath: () => context.base,
}))

describe('app router', () => {
  it('uses a retry-aware error boundary on authenticated routes', async () => {
    const root = path.resolve(process.cwd(), 'src/routes/_authenticated')
    const files = await readdir(root, { recursive: true })
    const routes = files.filter(
      (file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx')
    )
    const overrides = await Promise.all(
      routes.map(async (route) => {
        const source = await readFile(path.join(root, route), 'utf8')
        const override = source.match(/errorComponent:\s*([^,\s]+)/)?.[1]
        return override &&
          !['RouteError', 'FullscreenRouteError'].includes(override)
          ? route
          : null
      })
    )
    expect(overrides.filter(Boolean)).toEqual([])
  })

  it('gives every route its own error boundary', async () => {
    const source = await readFile(
      path.resolve(process.cwd(), 'src/main.tsx'),
      'utf8'
    )
    expect(source).toMatch(/defaultErrorComponent:\s*RouteError/)
  })
})

// The app mounts the $wikiId tree (/<wiki>/<page>/...) and the $page tree
// (/<page>/...) side by side; each matches only in its own context, so a page
// named after one of the other tree's screens can be reached.
describe('app router contexts', () => {
  async function found(pathname: string) {
    const { routeTree } = await import('./routeTree.gen')
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
      history: createMemoryHistory(),
    })
    return router.getMatchedRoutes(pathname).foundRoute?.id
  }

  // The first import transforms every route, @mochi/web and the rest of the
  // module graph, seconds of work no later import repeats; done here under its
  // own limit, so no case's limit is spent on it.
  beforeAll(async () => {
    await import('./routeTree.gen')
  }, 60_000)

  it.each(['history', 'edit', 'comments', 'attachments', 'revert'])(
    'reads /<wiki>/%s on the app path as the page of that name',
    async (page) => {
      Object.assign(context, {
        domain: false,
        fingerprint: null,
        base: '/wikis/',
      })
      expect(await found(`/w1/${page}`)).toBe('/_authenticated/$wikiId/$page/')
    }
  )

  it('reads a page screen on the app path in the $wikiId tree', async () => {
    Object.assign(context, {
      domain: false,
      fingerprint: null,
      base: '/wikis/',
    })
    expect(await found('/w1/home/history')).toBe(
      '/_authenticated/$wikiId/$page/history/'
    )
  })

  it.each([
    ['a domain route', { domain: true, fingerprint: 'abcdefghi', base: '/' }],
    [
      'a direct entity route',
      { domain: false, fingerprint: 'abcdefghi', base: '/abcdefghi/' },
    ],
  ])('reads /<page> as the page on %s', async (_, where) => {
    Object.assign(context, where)
    expect(await found('/history')).toBe('/_authenticated/$page/')
    expect(await found('/history/edit')).toBe('/_authenticated/$page/edit')
    // Nor does the $wikiId tree answer there for an address of its shape.
    expect(await found('/w1/home')).not.toBe('/_authenticated/$wikiId/$page/')
  })
})

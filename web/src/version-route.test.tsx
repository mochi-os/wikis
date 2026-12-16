// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { isNotFound } from '@tanstack/react-router'
import { Route as EntityVersion } from '@/routes/_authenticated/$page/history/$version'
import { Route as WikiVersion } from '@/routes/_authenticated/$wikiId/$page/history/$version'
import { describe, expect, it, vi } from 'vitest'

// The route as its file declares it.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => (options: object) => ({ options }),
}))

type Parse = (params: Record<string, string>) => Record<string, string>

function parse(route: unknown): Parse {
  return (route as { options: { params: { parse: Parse } } }).options.params
    .parse
}

function thrown(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

// A version in the address that is not a positive whole number once rendered
// an empty pane under the title "<page> version NaN": the routes now refuse
// it, so the router renders not-found and nothing is asked for.
describe.each([
  ['in a wiki', WikiVersion, { wikiId: 'abc123def', page: 'home' }],
  ['where the base names the wiki', EntityVersion, { page: 'home' }],
])('Version route %s', (_name, route, params) => {
  it.each(['1', '3', '120'])('takes version %s', (version) => {
    expect(parse(route)({ ...params, version })).toEqual({
      ...params,
      version,
    })
  })

  it.each(['abc', '0', '-1', '3abc', '1.5', '03', ''])(
    'renders not-found for version %j',
    (version) => {
      expect(isNotFound(thrown(() => parse(route)({ ...params, version })))).toBe(
        true
      )
    }
  )
})

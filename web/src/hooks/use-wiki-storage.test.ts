// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLastLocation, setLastLocation, setLastPage } from './use-wiki-storage'

const stored = vi.hoisted(() => new Map<string, string>())

vi.mock('@mochi/web', () => ({
  shellStorage: {
    getItem: async (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      stored.set(key, value)
    },
    removeItem: (key: string) => {
      stored.delete(key)
    },
  },
}))

describe('the page the wiki the app opens on reopens at', () => {
  beforeEach(() => {
    stored.clear()
  })

  it('follows the pages read in the wiki picked, under either of its names', async () => {
    setLastLocation('fp')
    await setLastPage(['fp', '1EntityId'], 'plans')
    expect(await getLastLocation()).toMatchObject({ wikiId: 'fp', pageSlug: 'plans' })
    await setLastPage(['other', 'fp'], 'notes')
    expect(await getLastLocation()).toMatchObject({ wikiId: 'fp', pageSlug: 'notes' })
  })

  it('is left alone by a page of another wiki, opened from a notification or a link', async () => {
    setLastLocation('fp', 'plans')
    await setLastPage(['other', undefined], 'notes')
    // THE POINT: the wiki picked stays the one the app opens on.
    expect(await getLastLocation()).toMatchObject({ wikiId: 'fp', pageSlug: 'plans' })
  })

  it('is not made a wiki of its own when none was picked', async () => {
    await setLastPage(['fp'], 'notes')
    expect(await getLastLocation()).toBeNull()
  })
})

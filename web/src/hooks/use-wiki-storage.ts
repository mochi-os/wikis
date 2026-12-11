// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
// Shell storage utilities for wiki app
import { shellStorage } from '@mochi/web'

const STORAGE_KEYS = {
  LAST_LOCATION: 'mochi-wikis-last-location',
} as const

interface LastLocation {
  wikiId: string
  pageSlug?: string
  timestamp: number
}

// Store the wiki picked in the sidebar, and the page it reopens at
export function setLastLocation(wikiId: string, pageSlug?: string): void {
  const location: LastLocation = {
    wikiId,
    pageSlug,
    timestamp: Date.now(),
  }
  shellStorage.setItem(STORAGE_KEYS.LAST_LOCATION, JSON.stringify(location))
}

// The page the wiki the app opens on reopens at: kept only when names, one
// wiki's id and fingerprint, include the wiki picked in the sidebar. A page
// of another wiki, opened from a notification or a link, changes nothing.
export async function setLastPage(
  names: (string | undefined)[],
  pageSlug: string
): Promise<void> {
  const last = await getLastLocation()
  if (!last || !names.includes(last.wikiId)) return
  setLastLocation(last.wikiId, pageSlug)
}

// Get last visited location
export async function getLastLocation(): Promise<LastLocation | null> {
  const stored = await shellStorage.getItem(STORAGE_KEYS.LAST_LOCATION)
  if (!stored) return null
  try {
    return JSON.parse(stored) as LastLocation
  } catch {
    return null
  }
}

// Clear last location (e.g., when wiki is deleted)
export function clearLastLocation(): void {
  shellStorage.removeItem(STORAGE_KEYS.LAST_LOCATION)
}

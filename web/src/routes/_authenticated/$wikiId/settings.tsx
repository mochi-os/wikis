// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import type { WikiSettingsTabId } from '@/features/wiki/wiki-settings'
import { SettingsScreen } from '@/features/wiki/wiki-screens'

type SettingsSearch = {
  tab?: WikiSettingsTabId
}

const validTabs: WikiSettingsTabId[] = [
  'settings',
  'access',
  'redirects',
  'replicas',
]

export const Route = createFileRoute('/_authenticated/$wikiId/settings')({
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    tab: validTabs.includes(search.tab as WikiSettingsTabId)
      ? (search.tab as WikiSettingsTabId)
      : undefined,
  }),
  component: WikiSettingsRoute,
})

function WikiSettingsRoute() {
  const { wikiId } = Route.useParams()
  const { tab } = Route.useSearch()
  const navigate = Route.useNavigate()
  const setActiveTab = (newTab: WikiSettingsTabId) => {
    void navigate({ search: { tab: newTab }, replace: true })
  }
  return (
    <SettingsScreen wikiId={wikiId} tab={tab} onTabChange={setActiveTab} />
  )
}

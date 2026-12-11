// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, redirect } from '@tanstack/react-router'
import { isEntityContext } from '@/api/request'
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

export const Route = createFileRoute('/_authenticated/settings')({
  // Entity routing only ({entity}/settings): there is no class-level action,
  // and at the class path the request falls through to the SPA catch-all, which
  // answers 200 HTML and renders an empty page.
  beforeLoad: () => {
    if (!isEntityContext()) throw redirect({ to: '/' })
  },
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    tab: validTabs.includes(search.tab as WikiSettingsTabId)
      ? (search.tab as WikiSettingsTabId)
      : undefined,
  }),
  component: WikiSettingsRoute,
})

function WikiSettingsRoute() {
  const { tab } = Route.useSearch()
  const navigate = Route.useNavigate()
  const setActiveTab = (newTab: WikiSettingsTabId) => {
    void navigate({ search: { tab: newTab }, replace: true })
  }
  return <SettingsScreen tab={tab} onTabChange={setActiveTab} />
}

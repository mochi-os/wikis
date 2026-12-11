// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, redirect } from '@tanstack/react-router'
import { isEntityContext } from '@/api/request'
import { changesQuery } from '@/hooks/use-wiki'
import { CHANGES_LIMIT, ChangesScreen } from '@/features/wiki/wiki-screens'

export const Route = createFileRoute('/_authenticated/changes')({
  // Entity routing only ({entity}/changes): there is no class-level action, and
  // at the class path the request falls through to the SPA catch-all, which
  // answers 200 HTML and renders an empty page.
  beforeLoad: () => {
    if (!isEntityContext()) throw redirect({ to: '/' })
  },
  // The address names what the view shows, so it is asked for beside the
  // route's code rather than once the view has mounted. Not awaited: the
  // view's query joins it. No wiki route holds this view, so its queries are
  // scoped as the view's are, to the app's own base.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(changesQuery('', CHANGES_LIMIT, 0))
  },
  component: ChangesRoute,
})

function ChangesRoute() {
  return <ChangesScreen />
}

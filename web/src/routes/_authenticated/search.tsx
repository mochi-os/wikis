// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { z } from 'zod'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { isEntityContext } from '@/api/request'
import { searchQuery } from '@/hooks/use-wiki'
import { SearchScreen } from '@/features/wiki/wiki-screens'

const searchSchema = z.object({
  q: z.string().optional(),
})

export const Route = createFileRoute('/_authenticated/search')({
  // Entity routing only ({entity}/search): there is no class-level action, and
  // at the class path the request falls through to the SPA catch-all, which
  // answers 200 HTML and renders an empty page.
  beforeLoad: () => {
    if (!isEntityContext()) throw redirect({ to: '/' })
  },
  validateSearch: searchSchema,
  // A search the address names is asked for beside the route's code, as the
  // view will ask for it, rather than once the view has mounted. No wiki
  // route holds this view, so the query is scoped as the view's is.
  loaderDeps: ({ search: { q } }) => ({ q }),
  loader: ({ context, deps }) => {
    if (deps.q) void context.queryClient.prefetchQuery(searchQuery('', deps.q))
  },
  component: SearchRoute,
})

function SearchRoute() {
  const { q } = Route.useSearch()
  return <SearchScreen query={q} />
}

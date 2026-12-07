// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { z } from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { searchQuery } from '@/hooks/use-wiki'
import { SearchScreen } from '@/features/wiki/wiki-screens'

const searchSchema = z.object({
  q: z.string().optional(),
})

export const Route = createFileRoute('/_authenticated/$wikiId/search')({
  validateSearch: searchSchema,
  // A search the address names is asked for beside the wiki's info, as the
  // view will ask for it, rather than once the view has mounted.
  loaderDeps: ({ search: { q } }) => ({ q }),
  loader: ({ params, context, deps }) => {
    if (deps.q) {
      void context.queryClient.prefetchQuery(
        searchQuery(wikiBaseURL(params.wikiId), deps.q)
      )
    }
  },
  component: WikiSearchRoute,
})

function WikiSearchRoute() {
  const { wikiId } = Route.useParams()
  const { q } = Route.useSearch()
  return <SearchScreen wikiId={wikiId} query={q} />
}

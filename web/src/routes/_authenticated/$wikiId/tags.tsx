// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { tagsQuery } from '@/hooks/use-wiki'
import { TagsScreen } from '@/features/wiki/wiki-screens'

export const Route = createFileRoute('/_authenticated/$wikiId/tags')({
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's query joins it.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(
      tagsQuery(wikiBaseURL(params.wikiId))
    )
  },
  component: WikiTagsRoute,
})

function WikiTagsRoute() {
  const { wikiId } = Route.useParams()
  return <TagsScreen wikiId={wikiId} />
}

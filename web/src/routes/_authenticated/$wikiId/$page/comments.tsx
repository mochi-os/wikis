// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { pageCommentsQuery, pageQuery } from '@/hooks/use-wiki'
import { CommentsScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$wikiId/$page/comments')({
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's queries join it.
  loader: ({ params, context }) => {
    const scope = wikiBaseURL(params.wikiId)
    // The page for its title, and its comments.
    void context.queryClient.prefetchQuery(pageQuery(scope, params.page))
    void context.queryClient.prefetchQuery(
      pageCommentsQuery(scope, params.page)
    )
  },
  component: CommentsRoute,
})

function CommentsRoute() {
  const { wikiId, page } = Route.useParams()
  return <CommentsScreen slug={page} wikiId={wikiId} />
}

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath } from '@mochi/web'
import { pageCommentsQuery, pageQuery } from '@/hooks/use-wiki'
import { CommentsScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$page/comments')({
  // As the wiki route's view: asked for beside the info.
  loader: ({ params, context }) => {
    const scope = getApiBasepath()
    // The page for its title, and its comments.
    void context.queryClient.prefetchQuery(pageQuery(scope, params.page))
    void context.queryClient.prefetchQuery(
      pageCommentsQuery(scope, params.page)
    )
  },
  component: CommentsRoute,
})

function CommentsRoute() {
  const { page } = Route.useParams()
  return <CommentsScreen slug={page ?? ''} />
}

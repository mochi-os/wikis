// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { pageHistoryQuery, pageQuery } from '@/hooks/use-wiki'
import { HISTORY_LIMIT, HistoryScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$wikiId/$page/history/')({
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's queries join it.
  loader: ({ params, context }) => {
    const scope = wikiBaseURL(params.wikiId)
    // The page for its title, and the history's first page as the view
    // asks for it.
    void context.queryClient.prefetchQuery(pageQuery(scope, params.page))
    void context.queryClient.prefetchQuery(
      pageHistoryQuery(scope, params.page, HISTORY_LIMIT, 0)
    )
  },
  component: PageHistoryRoute,
})

function PageHistoryRoute() {
  const { wikiId, page } = Route.useParams()
  return <HistoryScreen slug={page} wikiId={wikiId} />
}

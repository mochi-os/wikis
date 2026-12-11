// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath } from '@mochi/web'
import { pageHistoryQuery, pageQuery } from '@/hooks/use-wiki'
import { HISTORY_LIMIT, HistoryScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$page/history/')({
  // As the wiki route's view: asked for beside the info.
  loader: ({ params, context }) => {
    const scope = getApiBasepath()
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
  const { page } = Route.useParams()
  return <HistoryScreen slug={page ?? ''} />
}

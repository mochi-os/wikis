// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath } from '@mochi/web'
import { pageQuery } from '@/hooks/use-wiki'
import { WikiPageContent } from '@/features/wiki/wiki-page-content'

export const Route = createFileRoute('/_authenticated/$page/')({
  // As the wiki route's page: the content is asked for beside the info.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(
      pageQuery(getApiBasepath(), params.page)
    )
  },
  component: WikiPageRoute,
})

function WikiPageRoute() {
  const { page } = Route.useParams()
  return <WikiPageContent slug={page ?? ''} />
}

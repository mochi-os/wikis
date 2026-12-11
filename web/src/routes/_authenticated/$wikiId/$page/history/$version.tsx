// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { pageRevisionQuery } from '@/hooks/use-wiki'
import { RevisionScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute(
  '/_authenticated/$wikiId/$page/history/$version'
)({
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's queries join it.
  loader: ({ params, context }) => {
    const version = parseInt(params.version, 10)
    if (version > 0) {
      void context.queryClient.prefetchQuery(
        pageRevisionQuery(wikiBaseURL(params.wikiId), params.page, version)
      )
    }
  },
  component: RevisionViewRoute,
})

function RevisionViewRoute() {
  const { wikiId, page, version } = Route.useParams()
  return (
    <RevisionScreen
      slug={page}
      version={parseInt(version, 10)}
      wikiId={wikiId}
    />
  )
}

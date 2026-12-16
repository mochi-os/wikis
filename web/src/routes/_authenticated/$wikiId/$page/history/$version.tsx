// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { guardParams, paramShapes } from '@mochi/web'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { pageRevisionQuery } from '@/hooks/use-wiki'
import { RevisionScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute(
  '/_authenticated/$wikiId/$page/history/$version'
)({
  // A version is a positive whole number; any other address renders
  // not-found rather than an empty screen.
  params: { parse: guardParams({ version: paramShapes.natural }) },
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's queries join it.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(
      pageRevisionQuery(
        wikiBaseURL(params.wikiId),
        params.page,
        Number(params.version)
      )
    )
  },
  component: RevisionViewRoute,
})

function RevisionViewRoute() {
  const { wikiId, page, version } = Route.useParams()
  return (
    <RevisionScreen slug={page} version={Number(version)} wikiId={wikiId} />
  )
}

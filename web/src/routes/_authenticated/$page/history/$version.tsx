// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath, guardParams, paramShapes } from '@mochi/web'
import { pageRevisionQuery } from '@/hooks/use-wiki'
import { RevisionScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$page/history/$version')({
  // A version is a positive whole number; any other address renders
  // not-found rather than an empty screen.
  params: { parse: guardParams({ version: paramShapes.natural }) },
  // As the wiki route's view: asked for beside the info.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(
      pageRevisionQuery(getApiBasepath(), params.page, Number(params.version))
    )
  },
  component: RevisionViewRoute,
})

function RevisionViewRoute() {
  const { page, version } = Route.useParams()
  return <RevisionScreen slug={page ?? ''} version={Number(version)} />
}

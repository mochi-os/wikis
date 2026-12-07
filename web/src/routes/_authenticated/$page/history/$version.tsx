// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath } from '@mochi/web'
import { pageRevisionQuery } from '@/hooks/use-wiki'
import { RevisionScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$page/history/$version')({
  // As the wiki route's view: asked for beside the info.
  loader: ({ params, context }) => {
    const version = parseInt(params.version, 10)
    if (version > 0) {
      void context.queryClient.prefetchQuery(
        pageRevisionQuery(getApiBasepath(), params.page, version)
      )
    }
  },
  component: RevisionViewRoute,
})

function RevisionViewRoute() {
  const { page, version } = Route.useParams()
  return <RevisionScreen slug={page ?? ''} version={parseInt(version, 10)} />
}

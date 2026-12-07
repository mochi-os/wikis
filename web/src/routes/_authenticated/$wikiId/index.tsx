// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, Navigate } from '@tanstack/react-router'
import { useWikiBaseURL } from '@/context/wiki-base-url-context'

export const Route = createFileRoute('/_authenticated/$wikiId/')({
  component: WikiHomePage,
})

// The $wikiId tree serves only the app's own path (wikiRouted), where the
// segment names a wiki: go to its home page. On an entity or domain route a
// single segment is a page, which the $page tree serves.
function WikiHomePage() {
  const { wiki } = useWikiBaseURL()
  const { wikiId } = Route.useParams()
  return (
    <Navigate
      to='/$wikiId/$page'
      params={{ wikiId, page: wiki.home }}
      replace
    />
  )
}

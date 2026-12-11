// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useAuthStore } from '@mochi/web'
import { EditScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$wikiId/$page/edit')({
  beforeLoad: () => {
    const store = useAuthStore.getState()
    if (!store.isInitialized) {
      store.initialize()
    }
    if (!store.isAuthenticated) {
      throw redirect({ to: '/401' })
    }
  },
  component: WikiPageEditRoute,
})

function WikiPageEditRoute() {
  const { wikiId, page } = Route.useParams()
  return <EditScreen slug={page} wikiId={wikiId} />
}

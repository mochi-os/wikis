// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useEffect } from 'react'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useLingui } from '@lingui/react/macro'
import { GeneralError, Main, useAuthStore, usePageTitle } from '@mochi/web'
import { usePage } from '@/hooks/use-wiki'
import { PageEditor, PageEditorSkeleton } from '@/features/wiki/page-editor'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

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
  const { t } = useLingui()
  const { wikiId, page: slug } = Route.useParams()
  const navigate = useNavigate()
  const goBackToPage = () =>
    navigate({ to: '/$wikiId/$page', params: { wikiId, page: slug } })

  const { data, isLoading, error, refetch } = usePage(slug, {
    fresh: true,
  })
  const pageTitle =
    data && 'page' in data && typeof data.page === 'object' && data.page?.title
      ? data.page.title
      : slug
  usePageTitle(t`Edit: ${pageTitle}`)

  // A page reached through a redirect is edited at its own slug, as the page
  // view moves to it: the address then names the page a save writes.
  const canonical =
    data && 'page' in data && typeof data.page === 'object'
      ? data.page?.slug
      : undefined
  useEffect(() => {
    if (!canonical || canonical === slug) return
    void navigate({
      to: '/$wikiId/$page/edit',
      params: { wikiId, page: canonical },
      replace: true,
    })
  }, [canonical, slug, wikiId, navigate])

  if (isLoading) {
    return (
      <>
        <WikiRouteHeader
          title={t`Edit: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <PageEditorSkeleton />
        </Main>
      </>
    )
  }

  if (error) {
    return (
      <>
        <WikiRouteHeader
          title={t`Edit: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  // Page not found - create new
  if (data && 'error' in data && data.error === 'not_found') {
    return (
      <>
        <WikiRouteHeader
          title={t`Edit: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <PageEditor slug={slug} isNew wikiId={wikiId} />
        </Main>
      </>
    )
  }

  // Page found - edit existing
  if (data && 'page' in data && typeof data.page === 'object') {
    return (
      <>
        <WikiRouteHeader
          title={t`Edit: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <PageEditor page={data.page} slug={slug} wikiId={wikiId} />
        </Main>
      </>
    )
  }

  return null
}

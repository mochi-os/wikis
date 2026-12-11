// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from '@tanstack/react-router'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  usePageTitle,
  requestHelpers,
  Main,
  ConfirmDialog,
  GeneralError,
  toastAction,
  getErrorMessage,
} from '@mochi/web'
import { LogOut } from 'lucide-react'
import endpoints from '@/api/endpoints'
import { useWikiBaseURL } from '@/context/wiki-base-url-context'
import { useRssCopy } from '@/hooks/use-rss-copy'
import { pageQuery, scoped } from '@/hooks/use-wiki'
import { setLastPage } from '@/hooks/use-wiki-storage'
import { DeletePageDialog } from '@/features/wiki/delete-page'
import {
  PageActionsMenu,
  PageMissingMenu,
} from '@/features/wiki/page-actions-menu'
import { PageHeader } from '@/features/wiki/page-header'
import {
  PageView,
  PageNotFound,
  PageViewSkeleton,
} from '@/features/wiki/page-view'
import { RenamePageDialog } from '@/features/wiki/rename-page-dialog'
import { usePageShare, useWikiShare } from '@/features/wiki/share'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

interface WikiPageContentProps {
  // The wiki segment of a class-context route ($wikiId/$page); absent on an
  // entity- or domain-routed one ($page), where the address names the wiki.
  wikiId?: string
  slug: string
}

// A wiki page, written once for both routing contexts, as the page's other
// screens are (page-screens.tsx).
export function WikiPageContent({ wikiId, slug }: WikiPageContentProps) {
  const { t } = useLingui()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const goBackToWikis = () => navigate({ to: '/' })
  const { baseURL, wiki, permissions } = useWikiBaseURL()
  const backLabel = wiki.name ?? t`Back to wikis`
  const wikiEntity = wiki.fingerprint ?? wiki.id
  const wikiShare = useWikiShare(wikiEntity, wiki.name)

  // Can unsubscribe if viewing a subscribed wiki (has source)
  const canUnsubscribe = !!wiki.source
  const [isUnsubscribing, setIsUnsubscribing] = useState(false)
  const [unsubscribeConfirmOpen, setUnsubscribeConfirmOpen] = useState(false)

  const handleUnsubscribe = useCallback(async () => {
    setIsUnsubscribing(true)
    try {
      await toastAction(
        requestHelpers.post(scoped(baseURL, endpoints.wiki.unsubscribe), {}),
        {
          loading: t`Unsubscribing...`,
          success: t`Unsubscribed`,
          error: (error) => getErrorMessage(error, t`Failed to unsubscribe`),
        }
      )
      setUnsubscribeConfirmOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
      void navigate({ to: '/' })
    } catch {
      setIsUnsubscribing(false)
    }
  }, [baseURL, navigate, queryClient, t])

  const shouldRedirect = !slug

  // Fetch page data using the wiki's base URL
  const {
    data,
    isLoading,
    error: pageError,
    refetch,
  } = useQuery({
    // Keyed on the base URL, which is the prefix invalidatePage invalidates.
    // Keying on the fingerprint meant no page mutation ever matched, so tags
    // and the comment count stayed stale until a refocus or a navigation.
    // The page route's loader asked for it already, under the same key.
    ...pageQuery(baseURL, slug),
    enabled: !shouldRedirect,
  })

  // Handle case where API returns non-JSON (e.g., HTML error page)
  const isValidResponse = data && typeof data === 'object'
  const pageTitle = shouldRedirect
    ? (wiki.name ?? t`Wiki`)
    : isValidResponse &&
        'page' in data &&
        typeof data.page === 'object' &&
        data.page?.title
      ? data.page.title
      : slug
  usePageTitle(pageTitle)

  // The page the wiki reopens at, if it is the wiki the app opens on
  useEffect(() => {
    if (shouldRedirect) return
    void setLastPage([wikiEntity, wiki.id, wiki.fingerprint], slug)
  }, [shouldRedirect, wikiEntity, wiki.id, wiki.fingerprint, slug])

  // A page reached through a redirect renders under the requested slug while
  // its canonical slug differs. Replace the URL with the canonical slug so
  // the address, the query cache and mutation invalidation all agree.
  const canonical =
    isValidResponse && 'page' in data && typeof data.page === 'object'
      ? data.page?.slug
      : undefined
  useEffect(() => {
    if (shouldRedirect || !canonical || canonical === slug) return
    if (wikiId) {
      void navigate({
        to: '/$wikiId/$page',
        params: { wikiId, page: canonical },
        replace: true,
      })
    } else {
      void navigate({ to: '/$page', params: { page: canonical }, replace: true })
    }
  }, [shouldRedirect, canonical, slug, wikiId, navigate])

  // Rename dialog state (controlled mode so menu closes when dialog opens)
  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  // RSS feed handler
  const rss = useRssCopy(wikiId ?? wikiEntity)
  const pageShare = usePageShare(
    isValidResponse && 'page' in data && typeof data.page === 'object'
      ? data.page
      : undefined,
    wikiEntity
  )

  if (shouldRedirect) {
    return wikiId ? (
      <Navigate to='/$wikiId' params={{ wikiId }} />
    ) : (
      <Navigate to='/' />
    )
  }

  if (isLoading) {
    return (
      <>
        <WikiRouteHeader
          title={pageTitle}
          back={{ label: backLabel, onFallback: goBackToWikis }}
        />
        <Main>
          <PageViewSkeleton />
        </Main>
      </>
    )
  }

  if (pageError) {
    return (
      <>
        <WikiRouteHeader
          title={pageTitle}
          back={{ label: backLabel, onFallback: goBackToWikis }}
        />
        <Main>
          <GeneralError
            error={pageError}
            minimal
            mode='inline'
            reset={refetch}
          />
        </Main>
      </>
    )
  }

  // Handle invalid response (e.g., server returned HTML instead of JSON)
  if (data && !isValidResponse) {
    return (
      <>
        <WikiRouteHeader
          title={pageTitle}
          back={{ label: backLabel, onFallback: goBackToWikis }}
        />
        <Main>
          <div className='text-destructive'>
            <p>
              <Trans>Error: Received invalid response from server.</Trans>
            </p>
            <p className='text-muted-foreground mt-2 text-sm'>
              <Trans>
                Request URL: {baseURL}
                {slug}
              </Trans>
            </p>
          </div>
        </Main>
      </>
    )
  }

  // Check if page was not found
  if (isValidResponse && 'error' in data && data.error === 'not_found') {
    const notFoundMenu = (
      <PageMissingMenu
        slug={slug}
        wiki={wikiId}
        permissions={permissions}
        share={wikiShare}
        deleted={data.deleted}
      />
    )

    return (
      <>
        <WikiRouteHeader
          title={t`Page not found`}
          menuAction={notFoundMenu}
          back={{ label: backLabel, onFallback: goBackToWikis }}
        />
        <Main>
          <PageNotFound slug={slug} wikiId={wikiId} deleted={data.deleted} />
        </Main>
      </>
    )
  }

  // Page found
  if (isValidResponse && 'page' in data && typeof data.page === 'object') {
    const commentCount =
      isValidResponse && 'comments' in data ? (data.comments?.count ?? 0) : 0

    const actionsMenu = (
      <PageActionsMenu
        slug={slug}
        wiki={wikiId}
        permissions={permissions}
        comments={commentCount}
        unsubscribable={canUnsubscribe}
        unsubscribing={isUnsubscribing}
        onRename={() => setRenameDialogOpen(true)}
        onDelete={() => setDeleteDialogOpen(true)}
        onUnsubscribe={() => setUnsubscribeConfirmOpen(true)}
        onRss={(mode) => void rss.copy(mode)}
        onRevoke={() => void rss.revoke()}
        share={{ page: pageShare, wiki: wikiShare }}
      />
    )

    return (
      <>
        <PageHeader
          page={data.page}
          menuAction={actionsMenu}
          back={{ label: backLabel, onFallback: goBackToWikis }}
        />
        <Main className='pt-2'>
          <PageView
            page={data.page}
            missingLinks={'links' in data ? data.links?.missing : undefined}
            wikiId={wikiId}
          />
        </Main>
        <ConfirmDialog
          open={unsubscribeConfirmOpen}
          onOpenChange={setUnsubscribeConfirmOpen}
          title={t`Unsubscribe`}
          desc={t`Are you sure you want to unsubscribe from this wiki?`}
          confirmText={t`Unsubscribe`}
          icon={<LogOut className='size-4' />}
          destructive
          isLoading={isUnsubscribing}
          handleConfirm={() => void handleUnsubscribe()}
        />
        <DeletePageDialog
          slug={slug}
          title={data.page.title}
          wikiId={wikiId}
          homePage={wiki.home}
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
        />
        <RenamePageDialog
          slug={slug}
          wikiId={wikiId}
          open={renameDialogOpen}
          onOpenChange={setRenameDialogOpen}
        />
      </>
    )
  }

  return null
}

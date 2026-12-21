// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { PageHistoryResponse, Revision } from '@/types/wiki'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  GeneralError,
  Main,
  useAuthStore,
  useLoadMore,
  usePageTitle,
} from '@mochi/web'
import { useWikiBaseURL } from '@/context/wiki-base-url-context'
import {
  fetchPageHistory,
  usePage,
  usePageHistory,
  usePageRevision,
  useWikiScope,
} from '@/hooks/use-wiki'
import { AttachmentsPage } from '@/features/wiki/attachments-page'
import { PageComments } from '@/features/wiki/page-comments'
import { PageEditor, PageEditorSkeleton } from '@/features/wiki/page-editor'
import { PageHistory, PageHistorySkeleton } from '@/features/wiki/page-history'
import { RevertPage } from '@/features/wiki/revert-page'
import {
  RevisionView,
  RevisionViewSkeleton,
} from '@/features/wiki/revision-view'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

// The screens of a page, each written once for both routing contexts: a
// class-context route ($wikiId/$page/...) passes the wiki segment, an entity-
// or domain-routed one ($page/...) does not. The two route files only bind
// their parameters; they had drifted apart as copies (the entity screens drew
// no author avatars through the wiki's own route, read permissions from
// another context and labelled their back buttons otherwise).

/** How many revisions a page of history shows. */
export const HISTORY_LIMIT = 50

interface Target {
  to: string
  params?: Record<string, string>
}

// A route of the page in either context. TanStack types `to` as the union of
// generated route literals; both shapes below come from that set.
function pageTarget(slug: string, wikiId?: string): Target {
  return wikiId
    ? { to: '/$wikiId/$page', params: { wikiId, page: slug } }
    : { to: '/$page', params: { page: slug } }
}

function editTarget(slug: string, wikiId?: string): Target {
  return wikiId
    ? { to: '/$wikiId/$page/edit', params: { wikiId, page: slug } }
    : { to: '/$page/edit', params: { page: slug } }
}

// Back to the page itself, as every page screen goes.
function useBackToPage(slug: string, wikiId?: string) {
  const navigate = useNavigate()
  return () => void navigate(pageTarget(slug, wikiId) as never)
}

// The page's title for a screen's header, its slug until the page is read.
function usePageTitleText(slug: string): string {
  const { data } = usePage(slug)
  return data &&
    'page' in data &&
    typeof data.page === 'object' &&
    data.page?.title
    ? data.page.title
    : slug
}

// The wiki segment an author's avatar and style are asked for under: the
// route's, else the wiki's own fingerprint, which addresses the same gated
// route on an entity- or domain-routed page.
function useAssetsWiki(wikiId?: string): string {
  const { wiki } = useWikiBaseURL()
  return wikiId ?? wiki.fingerprint ?? wiki.id
}

interface PageScreenProps {
  slug: string
  wikiId?: string
}

export function AttachmentsScreen({ slug, wikiId }: PageScreenProps) {
  const { t } = useLingui()
  const back = useBackToPage(slug, wikiId)
  usePageTitle(t`Attachments`)
  return (
    <>
      <WikiRouteHeader
        title={t`Attachments`}
        back={{ label: t`Back to page`, onFallback: back }}
      />
      <Main>
        <AttachmentsPage />
      </Main>
    </>
  )
}

export function CommentsScreen({ slug, wikiId }: PageScreenProps) {
  const { t } = useLingui()
  const back = useBackToPage(slug, wikiId)
  const { permissions } = useWikiBaseURL()
  const identity = useAuthStore((s) => s.identity)
  const pageTitle = usePageTitleText(slug)
  usePageTitle(t`${pageTitle} - Comments`)
  return (
    <>
      <WikiRouteHeader
        title={t`${pageTitle} - Comments`}
        back={{ label: t`Back to page`, onFallback: back }}
      />
      <Main>
        <PageComments
          slug={slug}
          currentUserId={identity || undefined}
          isOwner={permissions.owner}
          canComment={permissions.edit}
        />
      </Main>
    </>
  )
}

export function EditScreen({ slug, wikiId }: PageScreenProps) {
  const { t } = useLingui()
  const navigate = useNavigate()
  const back = useBackToPage(slug, wikiId)
  const { data, isLoading, error, refetch } = usePage(slug, { fresh: true })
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
      ...(editTarget(canonical, wikiId) as object),
      replace: true,
    } as never)
  }, [canonical, slug, wikiId, navigate])

  const header = (
    <WikiRouteHeader
      title={t`Edit: ${pageTitle}`}
      back={{ label: t`Back to page`, onFallback: back }}
    />
  )

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <PageEditorSkeleton />
        </Main>
      </>
    )
  }

  // Only with nothing to edit: a refresh that fails under an open editor
  // leaves the page it already read, and the draft with it, in place.
  if (error && !data) {
    return (
      <>
        {header}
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
        {header}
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
        {header}
        <Main>
          <PageEditor page={data.page} slug={slug} wikiId={wikiId} />
        </Main>
      </>
    )
  }

  return null
}

export function HistoryScreen({ slug, wikiId }: PageScreenProps) {
  const { t } = useLingui()
  const back = useBackToPage(slug, wikiId)
  const assets = useAssetsWiki(wikiId)
  const { permissions } = useWikiBaseURL()
  const pageTitle = usePageTitleText(slug)
  usePageTitle(t`History: ${pageTitle}`)

  const { data, isLoading, error, refetch } = usePageHistory(slug, {
    limit: HISTORY_LIMIT,
  })

  const header = (
    <WikiRouteHeader
      title={t`History: ${pageTitle}`}
      back={{ label: t`Back to page`, onFallback: back }}
    />
  )

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <PageHistorySkeleton />
        </Main>
      </>
    )
  }

  if (error && !data) {
    return (
      <>
        {header}
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  if (data) {
    return (
      <>
        {header}
        <Main>
          <HistoryPages
            slug={slug}
            first={data}
            wikiId={wikiId}
            assets={assets}
            canRevert={permissions.edit}
          />
        </Main>
      </>
    )
  }

  return null
}

const NO_REVISIONS: Revision[] = []

// A page of history as the load-more list reads it. `next` is the cursor the
// server named for the page after, "" once none follows.
function historyPage(answer: PageHistoryResponse) {
  return {
    items: answer.revisions ?? NO_REVISIONS,
    total: answer.total ?? 0,
    next: answer.next ?? '',
  }
}

// The revisions read so far: the first page as the screen's query holds it,
// which an edit to the page refreshes, and each page after it by the cursor
// the page before named.
function HistoryPages({
  slug,
  first,
  wikiId,
  assets,
  canRevert,
}: PageScreenProps & {
  first: PageHistoryResponse
  assets: string
  canRevert: boolean
}) {
  const scope = useWikiScope()
  const list = useLoadMore<Revision>({
    fetcher: ({ after }) =>
      fetchPageHistory(scope, slug, HISTORY_LIMIT, after).then(historyPage),
    initial: historyPage(first),
    limit: HISTORY_LIMIT,
  })
  // The page's own version, which no row offers a revert to. A delete takes a
  // version and saves no revision, so on a deleted page every row is one the
  // page can be restored to.
  const deleted = first.deleted === true
  const current = deleted
    ? 0
    : (first.version ?? first.revisions?.[0]?.version ?? 1)
  return (
    <PageHistory
      slug={slug}
      revisions={list.items}
      currentVersion={current}
      deleted={deleted}
      canRevert={canRevert}
      wikiId={wikiId}
      assets={assets}
      hasMore={list.hasMore}
      onLoadMore={() => void list.loadMore()}
      loading={list.isLoading}
      failure={list.error}
      retry={() => void list.loadMore()}
      retrying={list.isLoading}
    />
  )
}

export function RevisionScreen({
  slug,
  wikiId,
  version,
}: PageScreenProps & { version: number }) {
  const { t } = useLingui()
  const back = useBackToPage(slug, wikiId)
  const assets = useAssetsWiki(wikiId)
  const { permissions } = useWikiBaseURL()
  usePageTitle(t`${slug} version ${version}`)
  const { data, isLoading, error, refetch } = usePageRevision(slug, version)

  const header = (
    <WikiRouteHeader
      title={t`${slug} version ${version}`}
      back={{ label: t`Back to page`, onFallback: back }}
    />
  )

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <RevisionViewSkeleton />
        </Main>
      </>
    )
  }

  if (error) {
    return (
      <>
        {header}
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  if (data) {
    return (
      <>
        {header}
        <Main>
          <RevisionView
            slug={slug}
            revision={data.revision}
            currentVersion={data.version.current}
            canRevert={permissions.edit}
            wikiId={wikiId}
            assets={assets}
          />
        </Main>
      </>
    )
  }

  // Nothing to ask for: the routes refuse a version that is not a positive
  // whole number, so this is a page with no name. Never a blank pane.
  return (
    <>
      {header}
      <Main>
        <GeneralError error={{ status: 404 }} minimal mode='inline' />
      </Main>
    </>
  )
}

export function RevertScreen({
  slug,
  wikiId,
  version,
}: PageScreenProps & { version: number }) {
  const { t } = useLingui()
  const back = useBackToPage(slug, wikiId)
  const { permissions } = useWikiBaseURL()
  usePageTitle(t`Revert: ${slug}`)

  const header = (
    <WikiRouteHeader
      title={t`Revert: ${slug}`}
      back={{ label: t`Back to page`, onFallback: back }}
    />
  )

  // A revert takes edit, which the server checks; a reader who reaches this
  // address without it is told so rather than offered a revert it refuses.
  if (!permissions.edit) {
    return (
      <>
        {header}
        <Main>
          <GeneralError error={{ status: 403 }} minimal mode='inline' />
        </Main>
      </>
    )
  }

  if (!version || version < 1) {
    return (
      <>
        {header}
        <Main>
          <div className='text-destructive'>
            <Trans>Invalid version number</Trans>
          </div>
        </Main>
      </>
    )
  }

  return (
    <>
      {header}
      <Main>
        <RevertPage slug={slug} version={version} wikiId={wikiId} />
      </Main>
    </>
  )
}

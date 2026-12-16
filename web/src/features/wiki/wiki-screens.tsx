// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { Change, ChangesResponse } from '@/types/wiki'
import { useLingui } from '@lingui/react/macro'
import { GeneralError, Main, useLoadMore, usePageTitle } from '@mochi/web'
import { useWikiBaseURLOptional } from '@/context/wiki-base-url-context'
import { WikiProvider, useWikiContext } from '@/context/wiki-context'
import {
  fetchChanges,
  useChanges,
  useTagPages,
  useTags,
  useWikiScope,
} from '@/hooks/use-wiki'
import { ChangesList, ChangesListSkeleton } from '@/features/wiki/changes-list'
import { PageEditor } from '@/features/wiki/page-editor'
import { SearchPage } from '@/features/wiki/search-page'
import { TagPages, TagPagesSkeleton } from '@/features/wiki/tag-pages'
import { TagsList, TagsListSkeleton } from '@/features/wiki/tags-list'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'
import {
  WikiSettings,
  type WikiSettingsTabId,
} from '@/features/wiki/wiki-settings'

// The screens of a wiki, each written once for both routing contexts, as the
// screens of a page are in page-screens.tsx: a class-context route
// ($wikiId/...) passes the wiki segment, an entity- or domain-routed one does
// not. The route files keep their loaders and bind their parameters.

/** How many changes a page of recent changes shows. */
export const CHANGES_LIMIT = 50

// The wiki a screen belongs to: the $wikiId route's, or on an entity- or
// domain-routed address, where these screens sit outside any wiki route, the
// one the layout reads for the address.
function useScreenWiki() {
  const routed = useWikiBaseURLOptional()
  const { info, permissions } = useWikiContext()
  return {
    wiki: routed?.wiki ?? info?.wiki,
    permissions: routed?.permissions ?? permissions,
  }
}

// Back to the wiki's home page, under the wiki's name.
function useBackToWiki(wikiId?: string) {
  const { t } = useLingui()
  const navigate = useNavigate()
  const { wiki } = useScreenWiki()
  const home = wiki?.home || 'home'
  return {
    label: wiki?.name || t`Back`,
    onFallback: () =>
      void navigate(
        (wikiId
          ? { to: '/$wikiId/$page', params: { wikiId, page: home } }
          : { to: '/' }) as never
      ),
  }
}

// The wiki segment authors' avatars are asked for under: the route's, else the
// wiki's own fingerprint, which addresses the same gated route.
function useAssetsWiki(wikiId?: string): string | undefined {
  const { wiki } = useScreenWiki()
  return wikiId ?? wiki?.fingerprint ?? wiki?.id
}

interface WikiScreenProps {
  wikiId?: string
}

export function ChangesScreen({ wikiId }: WikiScreenProps) {
  const { t } = useLingui()
  const back = useBackToWiki(wikiId)
  const assets = useAssetsWiki(wikiId)
  usePageTitle(t`Recent changes`)

  const { data, isLoading, error, refetch } = useChanges({
    limit: CHANGES_LIMIT,
  })

  const header = <WikiRouteHeader title={t`Recent changes`} back={back} />

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <ChangesListSkeleton />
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

  return (
    <>
      {header}
      <Main>
        <ChangesPages first={data} wikiId={wikiId} assets={assets} />
      </Main>
    </>
  )
}

const NO_CHANGES: Change[] = []

// The changes read so far: the first page as the screen's query holds it,
// which a change to the wiki refreshes, and each page after it by the cursor
// the page before named.
function ChangesPages({
  first,
  wikiId,
  assets,
}: {
  first?: ChangesResponse
  wikiId?: string
  assets?: string
}) {
  const scope = useWikiScope()
  const list = useLoadMore<Change>({
    fetcher: ({ after }) =>
      fetchChanges(scope, CHANGES_LIMIT, after).then((answer) => ({
        items: answer.changes ?? NO_CHANGES,
        total: answer.total ?? 0,
        next: answer.next ?? '',
      })),
    initial: {
      items: first?.changes ?? NO_CHANGES,
      total: first?.total ?? 0,
      next: first?.next ?? '',
    },
    limit: CHANGES_LIMIT,
  })
  return (
    <ChangesList
      changes={list.items}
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

export function SearchScreen({
  wikiId,
  query,
}: WikiScreenProps & { query?: string }) {
  const { t } = useLingui()
  const navigate = useNavigate()
  const back = useBackToWiki(wikiId)
  usePageTitle(t`Search`)

  // The query lives in the address, so a search can be shared and survives a
  // reload.
  const handleQueryChange = useCallback(
    (q: string) => {
      const search = { q: q || undefined }
      void navigate(
        (wikiId
          ? { to: '/$wikiId/search', params: { wikiId }, search, replace: true }
          : { to: '/search', search, replace: true }) as never
      )
    },
    [navigate, wikiId]
  )

  return (
    <>
      <WikiRouteHeader title={t`Search`} back={back} />
      <Main>
        <SearchPage
          initialQuery={query}
          wikiId={wikiId}
          onQueryChange={handleQueryChange}
        />
      </Main>
    </>
  )
}

export function SettingsScreen({
  wikiId,
  tab,
  onTabChange,
}: WikiScreenProps & {
  tab?: WikiSettingsTabId
  onTabChange: (tab: WikiSettingsTabId) => void
}) {
  const { t } = useLingui()
  const back = useBackToWiki(wikiId)
  const { wiki, permissions } = useScreenWiki()
  const wikiName = wiki?.name || t`Wiki`
  usePageTitle(t`${wikiName} settings`)
  return (
    <>
      <WikiRouteHeader title={t`${wikiName} settings`} back={back} />
      <Main>
        <WikiProvider>
          <WikiSettings
            activeTab={tab ?? 'settings'}
            onTabChange={onTabChange}
            wiki={wiki}
            permissions={permissions}
          />
        </WikiProvider>
      </Main>
    </>
  )
}

export function TagsScreen({ wikiId }: WikiScreenProps) {
  const { t } = useLingui()
  const back = useBackToWiki(wikiId)
  usePageTitle(t`All tags`)
  const { data, isLoading, error, refetch } = useTags()

  const header = <WikiRouteHeader title={t`All tags`} back={back} />

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <TagsListSkeleton />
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

  return (
    <>
      {header}
      <Main>
        <TagsList tags={data?.tags ?? []} wikiId={wikiId} />
      </Main>
    </>
  )
}

export function TagScreen({ wikiId, tag }: WikiScreenProps & { tag: string }) {
  const { t } = useLingui()
  const navigate = useNavigate()
  usePageTitle(t`Tag: ${tag}`)
  const { data, isLoading, error, refetch } = useTagPages(tag)

  // Back to every tag of the wiki.
  const back = {
    label: t`All tags`,
    onFallback: () =>
      void navigate(
        (wikiId
          ? { to: '/$wikiId/tags', params: { wikiId } }
          : { to: '/tags' }) as never
      ),
  }

  const header = <WikiRouteHeader title={t`Tag: ${tag}`} back={back} />

  if (isLoading) {
    return (
      <>
        {header}
        <Main>
          <TagPagesSkeleton />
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

  return (
    <>
      {header}
      <Main>
        <TagPages tag={tag} pages={data?.pages ?? []} wikiId={wikiId} />
      </Main>
    </>
  )
}

export function NewScreen({ wikiId, slug }: WikiScreenProps & { slug?: string }) {
  const { t } = useLingui()
  const back = useBackToWiki(wikiId)
  usePageTitle(t`New page`)
  return (
    <>
      <WikiRouteHeader title={t`New page`} back={back} />
      <Main>
        <PageEditor slug={slug ?? ''} isNew wikiId={wikiId} />
      </Main>
    </>
  )
}

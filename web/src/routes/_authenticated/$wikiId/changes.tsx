// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import type { Change } from '@/types/wiki'
import { useLingui } from '@lingui/react/macro'
import { GeneralError, usePageTitle, Main } from '@mochi/web'
import { wikiBaseURL } from '@/lib/wiki-base-url'
import { useWikiBaseURL } from '@/context/wiki-base-url-context'
import { useLoadMore } from '@/hooks/use-load-more'
import { changesQuery, useChanges } from '@/hooks/use-wiki'
import { ChangesList, ChangesListSkeleton } from '@/features/wiki/changes-list'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

const LIMIT = 50

export const Route = createFileRoute('/_authenticated/$wikiId/changes')({
  // The address names what the view shows, so it is asked for beside the
  // wiki's info rather than once the view has mounted. Not awaited: the
  // view's query joins it.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(
      changesQuery(wikiBaseURL(params.wikiId), LIMIT, 0)
    )
  },
  component: WikiChangesRoute,
})

function WikiChangesRoute() {
  const { t } = useLingui()
  const navigate = Route.useNavigate()
  const { wikiId } = Route.useParams()
  const { wiki } = useWikiBaseURL()
  const goBack = () =>
    navigate({
      to: '/$wikiId/$page',
      params: { wikiId, page: wiki.home ?? 'home' },
    })
  usePageTitle(t`Recent changes`)

  // Accumulate pages as user loads more
  const pages = useLoadMore<Change>(LIMIT)
  const offset = pages.offset
  const { data, isLoading, isFetching, error, refetch } = useChanges({
    limit: LIMIT,
    offset,
  })
  const list = pages.shown(data?.changes, data?.total)

  if (isLoading && offset === 0) {
    return (
      <>
        <WikiRouteHeader
          title={t`Recent changes`}
          back={{ label: wiki.name ?? t`Back`, onFallback: goBack }}
        />
        <Main>
          <ChangesListSkeleton />
        </Main>
      </>
    )
  }

  if (error && offset === 0) {
    return (
      <>
        <WikiRouteHeader
          title={t`Recent changes`}
          back={{ label: wiki.name ?? t`Back`, onFallback: goBack }}
        />
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  return (
    <>
      <WikiRouteHeader
        title={t`Recent changes`}
        back={{ label: wiki.name ?? t`Back`, onFallback: goBack }}
      />
      <Main>
        <ChangesList
          changes={list.items}
          wikiId={wikiId}
          total={list.total}
          onLoadMore={list.more}
          loading={offset > 0 && isLoading}
          failure={offset > 0 ? error : null}
          retry={() => void refetch()}
          retrying={isFetching}
        />
      </Main>
    </>
  )
}

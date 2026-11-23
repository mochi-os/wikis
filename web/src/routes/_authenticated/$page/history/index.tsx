// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type { Revision } from '@/types/wiki'
import { useLingui } from '@lingui/react/macro'
import { GeneralError, getApiBasepath, usePageTitle, Main } from '@mochi/web'
import { useLoadMore } from '@/hooks/use-load-more'
import {
  pageHistoryQuery,
  pageQuery,
  usePage,
  usePageHistory,
} from '@/hooks/use-wiki'
import { PageHistory, PageHistorySkeleton } from '@/features/wiki/page-history'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

const LIMIT = 50

export const Route = createFileRoute('/_authenticated/$page/history/')({
  // As the wiki route's view: asked for beside the info.
  loader: ({ params, context }) => {
    const scope = getApiBasepath()
    // The page for its title, and the history's first page as the view
    // asks for it.
    void context.queryClient.prefetchQuery(pageQuery(scope, params.page))
    void context.queryClient.prefetchQuery(
      pageHistoryQuery(scope, params.page, LIMIT, 0)
    )
  },
  component: PageHistoryRoute,
})

function PageHistoryRoute() {
  const { t } = useLingui()
  const params = Route.useParams()
  const slug = params.page ?? ''
  const navigate = useNavigate()
  const goBackToPage = () => navigate({ to: '/$page', params: { page: slug } })
  const { data: pageData } = usePage(slug)
  const pageTitle =
    pageData &&
    'page' in pageData &&
    typeof pageData.page === 'object' &&
    pageData.page?.title
      ? pageData.page.title
      : slug
  usePageTitle(t`History: ${pageTitle}`)

  const pages = useLoadMore<Revision>(LIMIT)
  const offset = pages.offset
  const { data, isLoading, isFetching, error, refetch } = usePageHistory(slug, {
    limit: LIMIT,
    offset,
  })
  const list = pages.shown(data?.revisions, data?.total)
  const revisions = list.items

  if (isLoading && offset === 0) {
    return (
      <>
        <WikiRouteHeader
          title={t`History: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <PageHistorySkeleton />
        </Main>
      </>
    )
  }

  if (error && offset === 0) {
    return (
      <>
        <WikiRouteHeader
          title={t`History: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  if (data || revisions.length > 0) {
    const currentVersion = revisions[0]?.version ?? 1
    return (
      <>
        <WikiRouteHeader
          title={t`History: ${pageTitle}`}
          back={{ label: t`Back to page`, onFallback: goBackToPage }}
        />
        <Main>
          <PageHistory
            slug={slug}
            revisions={revisions}
            currentVersion={currentVersion}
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

  return null
}

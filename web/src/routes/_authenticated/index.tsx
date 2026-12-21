// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import type { WikiInfo, InfoResponse, WikiPermissions } from '@/types/wiki'
import { plural, t } from '@lingui/core/macro'
import { Trans } from '@lingui/react/macro'
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  GeneralError,
  Main,
  PageHeader as CommonPageHeader,
  ListCard,
  getErrorMessage,
  isDomainEntityRouting,
  toastAction,
  useFormat,
  usePageTitle,
  naturalCompare,
  path,
  shellNavigateTop,
} from '@mochi/web'
import { BookMarked, BookOpen, Ellipsis, LogOut, Plus, Rss } from 'lucide-react'
import endpoints from '@/api/endpoints'
import {
  wikisRequest,
  isEntityContext,
  anonymousRefusal,
} from '@/api/request'
import { useSidebarContext } from '@/context/sidebar-context'
import { WikiBaseURLProvider } from '@/context/wiki-base-url-context'
import { usePermissions, useWikiContext } from '@/context/wiki-context'
import { useRssCopy } from '@/hooks/use-rss-copy'
import {
  usePage,
  useUnsubscribeWiki,
  useJoinWiki,
  joinWikiWithRetry,
} from '@/hooks/use-wiki'
import {
  setLastPage,
  getLastLocation,
  clearLastLocation,
} from '@/hooks/use-wiki-storage'
import { DeletePageDialog } from '@/features/wiki/delete-page'
import { InlineWikiSearch } from '@/features/wiki/inline-wiki-search'
import { PageActionsMenu } from '@/features/wiki/page-actions-menu'
import { PageHeader } from '@/features/wiki/page-header'
import {
  PageView,
  PageNotFound,
  PageViewSkeleton,
} from '@/features/wiki/page-view'
import { RenamePageDialog } from '@/features/wiki/rename-page-dialog'
import { usePageShare, useWikiShare } from '@/features/wiki/share'
import { WikiRouteHeader } from '@/features/wiki/wiki-route-header'

interface IndexRouteData extends InfoResponse {
  infoError?: string
}

type WikiType = 'owned' | 'subscribed'

interface WikiItem {
  id: string
  name: string
  type: WikiType
  fingerprint?: string
  home: string
  pages?: number
  updated?: number
}

// Module-level flag to track if we've already done initial redirect check (resets on page refresh)
let hasCheckedRedirect = false

export const Route = createFileRoute('/_authenticated/')({
  loader: async (): Promise<IndexRouteData> => {
    let info: InfoResponse
    try {
      info = await wikisRequest.get<InfoResponse>(endpoints.wiki.info)
    } catch (error) {
      // A visitor with no account on the app's own path: send them where core
      // sends anonymous visitors of every other app, rather than rendering a
      // refusal they cannot act on.
      if (anonymousRefusal(error)) {
        shellNavigateTop('/')
        return { entity: false, wikis: [] }
      }
      return {
        entity: false,
        wikis: [],
        infoError: getErrorMessage(error, t`Failed to load wikis`),
      }
    }

    // Only redirect on first load, not on subsequent navigations
    if (hasCheckedRedirect) {
      return info
    }
    hasCheckedRedirect = true

    // In class context, check for last visited wiki and redirect if it still exists
    if (!info.entity) {
      const lastLocation = await getLastLocation()
      if (lastLocation) {
        const allWikis = info.wikis || []
        const wiki = allWikis.find(
          (w) =>
            w.id === lastLocation.wikiId ||
            w.fingerprint === lastLocation.wikiId
        )
        if (wiki) {
          // Use fingerprint for shorter URLs when available
          const wikiId = wiki.fingerprint || wiki.id
          // Get home page slug - wikis have it, bookmarks need to use 'home' as default
          const wikiHome = 'home' in wiki ? wiki.home : 'home'
          const page = lastLocation.pageSlug || wikiHome
          throw redirect({ to: '/$wikiId/$page', params: { wikiId, page } })
        } else {
          clearLastLocation()
        }
      }
    }

    return info
  },
  component: IndexPage,
  errorComponent: ({ error, reset }) => (
    <GeneralError error={error} reset={reset} minimal mode='inline' />
  ),
})

// Compute the entity baseURL used for resolving attachment paths in markdown
// content. Mirrors the logic in $wikiId/route.tsx but for the index route, where
// the URL is `/` (domain entity routing) or `/<entity>/` (path-routed entity).
function computeEntityBaseURL(): string {
  if (isDomainEntityRouting()) return '/-/'
  const firstSegment = window.location.pathname.match(/^\/([^/]+)/)?.[1] ?? ''
  return firstSegment ? `/${firstSegment}/-/` : '/-/'
}

const defaultPermissions: WikiPermissions = {
  view: false,
  edit: false,
  delete: false,
  manage: false,
  owner: false,
}

function IndexPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const retryInfo = useCallback(() => {
    void router.invalidate()
  }, [router])

  // If we're in entity context, show the wiki's home page directly
  if ((isEntityContext() || data.entity) && data.wiki) {
    return (
      <WikiBaseURLProvider
        baseURL={computeEntityBaseURL()}
        wiki={data.wiki}
        permissions={data.permissions ?? defaultPermissions}
      >
        <WikiHomePage
          wikiId={data.wiki.fingerprint ?? data.wiki.id}
          homeSlug={data.wiki.home}
          infoError={data.infoError}
          onRetryInfo={retryInfo}
        />
      </WikiBaseURLProvider>
    )
  }

  // Class context - show wikis list
  return (
    <WikisListPage
      wikis={data.wikis}
      infoError={data.infoError}
      onRetryInfo={retryInfo}
    />
  )
}

function WikiHomePage({
  wikiId,
  homeSlug,
  infoError,
  onRetryInfo,
}: {
  wikiId: string
  homeSlug: string
  infoError?: string
  onRetryInfo: () => void
}) {
  const navigate = useNavigate()
  // No Back button: this component only renders where the wiki itself is the
  // root of the routing context - a domain like docs.mochi-os.org, or an
  // entity path - so the '/' a Back would navigate to is this very route. The
  // button sat in the header doing nothing on arrival, and once a fallback had
  // pushed a history entry it toggled between two pages forever.
  const { data, isLoading, error, refetch } = usePage(homeSlug)
  const permissions = usePermissions()
  const unsubscribeWiki = useUnsubscribeWiki()
  const pageTitle =
    data && 'page' in data && typeof data.page === 'object' && data.page?.title
      ? data.page.title
      : t`Home`
  usePageTitle(pageTitle)

  // The page the wiki reopens at, if it is the wiki the app opens on
  useEffect(() => {
    void setLastPage([wikiId], homeSlug)
  }, [wikiId, homeSlug])

  // Rename dialog state (controlled mode so menu closes when dialog opens)
  const [renameDialogOpen, setRenameDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [unsubscribeConfirmOpen, setUnsubscribeConfirmOpen] = useState(false)
  const infoErrorBanner = infoError ? (
    <GeneralError
      error={infoError}
      minimal
      mode='inline'
      reset={onRetryInfo}
      className='px-4 pt-4'
    />
  ) : null

  // Unsubscribe handler
  const handleUnsubscribe = useCallback(async () => {
    try {
      await toastAction(unsubscribeWiki.mutateAsync(), {
        loading: t`Unsubscribing...`,
        success: t`Unsubscribed`,
        error: (error) => getErrorMessage(error, t`Failed to unsubscribe`),
      })
      setUnsubscribeConfirmOpen(false)
      void navigate({ to: '/' })
    } catch {
      // toast already shown
    }
  }, [unsubscribeWiki, navigate])

  // Can unsubscribe if viewing a subscribed wiki (has source)
  const { info } = useWikiContext()
  const canUnsubscribe = !!info?.wiki?.source
  const pageShare = usePageShare(
    data && 'page' in data && typeof data.page === 'object'
      ? data.page
      : undefined,
    wikiId
  )
  const wikiShare = useWikiShare(wikiId, info?.wiki?.name ?? '')

  const rss = useRssCopy(wikiId)

  if (isLoading) {
    return (
      <>
        <WikiRouteHeader title={pageTitle} />
        {infoErrorBanner}
        <Main>
          <PageViewSkeleton />
        </Main>
      </>
    )
  }

  if (error) {
    return (
      <>
        <WikiRouteHeader title={pageTitle} />
        {infoErrorBanner}
        <Main>
          <GeneralError error={error} minimal mode='inline' reset={refetch} />
        </Main>
      </>
    )
  }

  // Check if page was not found
  if (data && 'error' in data && data.error === 'not_found') {
    return (
      <>
        <WikiRouteHeader title={t`Page not found`} />
        {infoErrorBanner}
        <Main>
          {/* No wiki segment: the router's base names the wiki here, so
              Create and History go through the $page routes, as the found
              page's links do. */}
          <PageNotFound slug={homeSlug} deleted={data.deleted} />
        </Main>
      </>
    )
  }

  // Page found
  if (data && 'page' in data && typeof data.page === 'object') {
    // The page as the server names it: the home setting may be a redirect's
    // source, and every action addresses the page itself, as the page routes
    // do.
    const slug = data.page.slug || homeSlug
    const actionsMenu = (
      <PageActionsMenu
        slug={slug}
        permissions={permissions}
        comments={data && 'comments' in data ? (data.comments?.count ?? 0) : 0}
        unsubscribable={canUnsubscribe}
        unsubscribing={unsubscribeWiki.isPending}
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
        <PageHeader page={data.page} menuAction={actionsMenu} />
        {infoErrorBanner}
        <Main className='pt-2'>
          <PageView
            page={data.page}
            missingLinks={'links' in data ? data.links?.missing : undefined}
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
          isLoading={unsubscribeWiki.isPending}
          handleConfirm={handleUnsubscribe}
        />
        <DeletePageDialog
          slug={slug}
          title={data.page.title}
          homePage={slug}
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
        />
        <RenamePageDialog
          slug={slug}
          open={renameDialogOpen}
          onOpenChange={setRenameDialogOpen}
        />
      </>
    )
  }

  return null
}

interface WikisListPageProps {
  wikis?: Array<{
    id: string
    name: string
    home: string
    source?: string
    fingerprint?: string
  }>
  infoError?: string
  onRetryInfo: () => void
}

interface RecommendedWiki {
  id: string
  name: string
  blurb: string
  fingerprint: string
  server: string
}

interface RecommendationsResponse {
  wikis: RecommendedWiki[]
}

function WikisListPage({ wikis, infoError, onRetryInfo }: WikisListPageProps) {
  usePageTitle(t`Wikis`)
  const { formatNumber, formatTimestamp } = useFormat()
  const { openCreateDialog } = useSidebarContext()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const router = useRouter()
  const joinWiki = useJoinWiki()
  const [pendingWikiId, setPendingWikiId] = useState<string | null>(null)
  const [unsubscribeId, setUnsubscribeId] = useState<string | null>(null)

  const unsubscribeMutation = useMutation({
    mutationFn: (wiki: WikiItem) =>
      wikisRequest.post(path`${wiki.fingerprint ?? wiki.id}/-/unsubscribe`, {
        wiki: wiki.id,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
      setUnsubscribeId(null)
      void navigate({ to: '/' })
    },
  })

  const rss = useRssCopy('*')

  // Combine all wikis into a single list with type indicators
  const allWikis: WikiItem[] = [
    ...(wikis || []).map((w) => ({
      id: w.id,
      name: w.name,
      type: (w.source ? 'subscribed' : 'owned') as WikiType,
      fingerprint: w.fingerprint,
      home: w.home,
      pages: (w as WikiInfo).pages,
      updated: (w as WikiInfo).updated,
    })),
  ].sort((a, b) => naturalCompare(a.name, b.name))

  const hasWikis = allWikis.length > 0

  // Set of subscribed wiki IDs for inline search
  const subscribedWikiIds = useMemo(
    () =>
      new Set(
        allWikis.flatMap((w) =>
          [w.id, w.fingerprint].filter((x): x is string => !!x)
        )
      ),
    [allWikis]
  )

  // Recommendations query
  const { data: recommendationsData, isError: isRecommendationsError } =
    useQuery({
      queryKey: ['wikis', 'recommendations'],
      queryFn: () =>
        wikisRequest.get<RecommendationsResponse>(
          endpoints.wiki.recommendations
        ),
      retry: false,
      refetchOnWindowFocus: false,
    })
  const recommendations = recommendationsData?.wikis ?? []

  const handleSubscribeRecommendation = async (wiki: RecommendedWiki) => {
    if (pendingWikiId === wiki.id) return
    setPendingWikiId(wiki.id)
    try {
      await toastAction(
        joinWikiWithRetry(joinWiki, wiki.id, wiki.server || undefined),
        {
          loading: t`Subscribing...`,
          success: t`Subscribed to ${wiki.name}`,
          error: (error) => getErrorMessage(error, t`Failed to subscribe`),
        }
      )
      void router.invalidate()
      void queryClient.invalidateQueries({
        queryKey: ['wikis', 'recommendations'],
      })
    } catch {
      // toast already shown
    } finally {
      setPendingWikiId(null)
    }
  }

  return (
    <>
      <CommonPageHeader
        title={t`Wikis`}
        icon={<BookOpen className='size-4 md:size-5' />}
        menuAction={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant='ghost'
                size='icon'
                aria-label={t`Wiki actions`}
                className='size-11 md:size-9'
              >
                <Ellipsis className='size-4' />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Rss className='me-2 size-4' />
                  <Trans>RSS feed</Trans>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onSelect={() => void rss.copy('changes')}>
                    <Trans>Changes</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void rss.copy('comments')}>
                    <Trans>Comments</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void rss.copy('all')}>
                    <Trans>Changes and comments</Trans>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void rss.revoke()}>
                    <Trans>Revoke access</Trans>
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      <Main>
        {infoError ? (
          <GeneralError
            error={infoError}
            minimal
            mode='inline'
            reset={onRetryInfo}
            className='pb-6'
          />
        ) : null}
        {!hasWikis ? (
          <div className='bg-muted/10 mx-auto flex max-w-2xl flex-col items-center rounded-2xl border p-6 text-center md:p-8'>
            <BookOpen className='text-muted-foreground mx-auto mb-3 h-10 w-10 opacity-70' />
            <p className='mb-1 text-base font-semibold'>
              <Trans>Start your first wiki</Trans>
            </p>
            <p className='text-muted-foreground mb-5 max-w-md text-sm'>
              <Trans>
                Search for a wiki to subscribe, or create one to publish your
                own documentation.
              </Trans>
            </p>
            <div className='w-full max-w-md'>
              <InlineWikiSearch subscribedIds={subscribedWikiIds} />
            </div>
            <Button
              variant='outline'
              onClick={openCreateDialog}
              className='mt-4'
            >
              <Plus className='me-2 h-4 w-4' />
              <Trans>Create wiki</Trans>
            </Button>

            {!isRecommendationsError &&
              recommendations.filter((rec) => !subscribedWikiIds.has(rec.id))
                .length > 0 && (
                <>
                  <hr className='my-6 w-full max-w-md border-t' />
                  <div className='w-full max-w-md text-start'>
                    <p className='text-muted-foreground mb-3 text-xs font-medium tracking-wide uppercase'>
                      <Trans>Recommended wikis</Trans>
                    </p>
                    <div className='divide-border overflow-hidden rounded-xl border'>
                      {recommendations
                        .filter((rec) => !subscribedWikiIds.has(rec.id))
                        .map((rec) => {
                          const isPending = pendingWikiId === rec.id

                          return (
                            <div
                              key={rec.id}
                              className='hover:bg-hover flex items-center justify-between gap-3 px-4 py-3 transition-colors'
                            >
                              <div className='flex min-w-0 flex-1 items-center gap-3'>
                                <div className='flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-500/10'>
                                  <BookOpen className='h-4 w-4 text-emerald-600' />
                                </div>
                                <div className='flex min-w-0 flex-1 flex-col'>
                                  <span className='truncate text-sm font-medium'>
                                    {rec.name}
                                  </span>
                                  {rec.blurb && (
                                    <span className='text-muted-foreground truncate text-xs'>
                                      {rec.blurb}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <Button
                                size='sm'
                                onClick={() =>
                                  handleSubscribeRecommendation(rec)
                                }
                                loading={isPending}
                              >
                                {/* button-icon-ok: Subscribe has no conventional glyph; every sibling app ships it text-only */}
                                <Trans>Subscribe</Trans>
                              </Button>
                            </div>
                          )
                        })}
                    </div>
                  </div>
                </>
              )}
          </div>
        ) : (
          <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
            {allWikis.map((wiki) => {
              const isSubscribed = wiki.type === 'subscribed'
              const pages = formatNumber(wiki.pages ?? 0)
              return (
                <ListCard
                  key={wiki.id}
                  icon={
                    isSubscribed ? (
                      <BookMarked className='h-5 w-5' />
                    ) : (
                      <BookOpen className='h-5 w-5' />
                    )
                  }
                  title={wiki.name}
                  highlighted={isSubscribed}
                  renderLink={(className) => (
                    <Link
                      preload={false}
                      to='/$wikiId/$page'
                      params={{
                        wikiId: wiki.fingerprint ?? wiki.id,
                        page: wiki.home,
                      }}
                      className={className}
                    >
                      <span className='sr-only'>
                        <Trans>Open {wiki.name}</Trans>
                      </span>
                    </Link>
                  )}
                  menu={
                    isSubscribed && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant='ghost'
                            size='icon'
                            aria-label={t`Wiki actions`}
                            className='size-8 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100'
                          >
                            <Ellipsis className='size-4' />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align='end'>
                          <DropdownMenuItem
                            onSelect={() => setUnsubscribeId(wiki.id)}
                            disabled={
                              unsubscribeMutation.isPending &&
                              unsubscribeId === wiki.id
                            }
                          >
                            {unsubscribeMutation.isPending &&
                            unsubscribeId === wiki.id
                              ? t`Unsubscribing...`
                              : t`Unsubscribe`}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  }
                >
                  {(wiki.pages !== undefined || wiki.updated) && (
                    <p className='text-muted-foreground mt-1 text-xs'>
                      {wiki.pages !== undefined &&
                        plural(wiki.pages, {
                          one: `${pages} page`,
                          other: `${pages} pages`,
                        })}
                      {wiki.pages !== undefined && wiki.updated && (
                        <span aria-hidden='true'> · </span>
                      )}
                      {wiki.updated && (
                        <Trans>Updated {formatTimestamp(wiki.updated)}</Trans>
                      )}
                    </p>
                  )}
                </ListCard>
              )
            })}
          </div>
        )}
      </Main>

      <ConfirmDialog
        open={!!unsubscribeId}
        onOpenChange={(open) => {
          if (!open) setUnsubscribeId(null)
        }}
        title={t`Unsubscribe`}
        desc={t`Are you sure you want to unsubscribe from this wiki?`}
        confirmText={t`Unsubscribe`}
        icon={<LogOut className='size-4' />}
        destructive
        isLoading={unsubscribeMutation.isPending}
        handleConfirm={async () => {
          const wiki = allWikis.find((w) => w.id === unsubscribeId)
          if (!wiki) return
          try {
            await toastAction(unsubscribeMutation.mutateAsync(wiki), {
              loading: t`Unsubscribing...`,
              success: t`Unsubscribed`,
              error: (error) =>
                getErrorMessage(error, t`Failed to unsubscribe`),
            })
          } catch {
            // toast already shown
          }
        }}
      />
    </>
  )
}

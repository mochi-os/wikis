// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback, useId, useState } from 'react'
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type {
  PageResponse,
  PageNotFoundResponse,
  PageEditResponse,
  NewPageResponse,
  PageHistoryResponse,
  PageRevisionResponse,
  PageRevertResponse,
  PageDeleteResponse,
  TagsResponse,
  TagPagesResponse,
  TagAddResponse,
  TagRemoveResponse,
  ChangesResponse,
  SearchResponse,
  SettingsResponse,
  SettingsSetResponse,
  RedirectsResponse,
  RedirectSetResponse,
  RedirectDeleteResponse,
  CommentsResponse,
  CommentCreateResponse,
  CommentEditResponse,
  CommentDeleteResponse,
  AttachmentsResponse,
  AttachmentUploadResponse,
  AttachmentDeleteResponse,
  AttachmentUpdateResponse,
  InfoResponse,
} from '@/types/wiki'
import {
  path,
  requestHelpers,
  optimistic,
  MUTATION_SKIPPED,
  isMutationSkipped,
  textUnchanged,
  useAuthStore,
  useUploadProgress,
  type DiffViewStyle,
  type MutationFnResult,
  type TransferProgress,
} from '@mochi/web'
import endpoints from '@/api/endpoints'
import { wikisRequest } from '@/api/request'
import { useWikiBaseURLOptional } from '@/context/wiki-base-url-context'

// No slug filter: a page reached through a redirect is cached under the
// requested slug, which mutations do not know. The scope keeps this to one
// wiki's pages.
function invalidatePage(
  queryClient: ReturnType<typeof useQueryClient>,
  scope: string
) {
  void queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'page'] })
}

/**
 * Marks this wiki's held pages stale, for a change that alters what a page
 * shows without passing through a page mutation: a redirect set or removed,
 * an attachment deleted (the server rewrites the pages that embed it).
 */
export function useInvalidatePages() {
  const queryClient = useQueryClient()
  const scope = useWikiScope()
  return useCallback(
    () => invalidatePage(queryClient, scope),
    [queryClient, scope]
  )
}

/**
 * An endpoint under a wiki's base URL. Both halves are already encoded: the
 * base is wikiBaseURL's (or a route's own), or '' in class context, where the
 * endpoint resolves against the app's base, and the endpoint is the table's.
 */
export function scoped(base: string, endpoint: string): string {
  return `${base}${endpoint}`
}

// Resolve an entity-scoped endpoint URL. When inside a WikiBaseURLProvider
// (entity context like /wikis/{fingerprint}/...), prefixes the endpoint with the
// entity base URL to form an absolute path. In class context (no provider), the
// endpoint is returned as-is and resolved by getApiBasepath().
//
// The resolver keeps its identity until the base URL changes. The settings tabs
// name it in the dependencies of the effect that loads them, and a fresh
// function per render made each finished request start the next one, so the
// Access, Redirects and Replicas tabs fetched without end.
export function useEntityEndpoint() {
  const baseURL = useWikiBaseURLOptional()?.baseURL
  return useCallback(
    (endpoint: string) => scoped(baseURL ?? '', endpoint),
    [baseURL]
  )
}

// Every query key carries the wiki, or React Query answers a second wiki's
// visit from the first one's cache. The base URL carries the fingerprint in
// entity context; in class context one wiki is in play and '' is the stable
// answer.
export function useWikiScope(): string {
  return useWikiBaseURLOptional()?.baseURL ?? ''
}

// Wiki info

export type WikiInfoResponse = InfoResponse

// The key the info answer is cached under. The route loaders seed it with the
// answer they already fetched, so a navigation costs one request rather than
// two: the loader's, then this query's on mount.
export function wikiInfoKey(wikiId?: string) {
  return ['wiki', 'info', wikiId ?? '']
}

// In class context the URL's wiki is prefixed so the wiki-scoped info action
// answers (the class-level one carries no wiki or permissions). In entity
// context the plain endpoint already resolves wiki-scoped.
export function useWikiInfo(wikiId?: string) {
  return useQuery({
    queryKey: wikiInfoKey(wikiId),
    queryFn: () =>
      wikisRequest.get<WikiInfoResponse>(
        wikiId ? path`${wikiId}/-/information` : endpoints.wiki.info
      ),
    // Long enough that the loader's seed is still fresh when the provider
    // mounts; without it React Query refetches in the background on every
    // mount and the saving is lost.
    staleTime: 30_000,
  })
}

// Page queries

/**
 * A page as the page view asks for it. The page route's loader starts it
 * beside the wiki's info, from the address alone, so the content no longer
 * waits for the info and the route's code first; the window keeps that answer
 * when the view mounts, and the wiki's websocket still invalidates it.
 *
 * @param scope The wiki's base URL, or '' in class context, where the page
 *   endpoint resolves against the app's own base, as useEntityEndpoint does.
 */
export function pageQuery(scope: string, slug: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'page', slug],
    queryFn: () =>
      requestHelpers.get<PageResponse | PageNotFoundResponse>(
        scoped(scope, endpoints.wiki.page(slug))
      ),
    staleTime: 30_000,
  })
}

/**
 * @param options.fresh Read the page afresh before answering: the editor
 *   seeds its draft once, from the first page it is given, and the version a
 *   save names is that page's, so a held copy another edit has since passed
 *   would be refused on saving. The fresh read is kept under a key of this
 *   mount's own, below the page's, so no held copy answers it: it loads until
 *   the page has been read since the mount, and every invalidation that
 *   reaches the page reaches it.
 */
export function usePage(slug: string, options: { fresh?: boolean } = {}) {
  const scope = useWikiScope()
  const mount = useId()
  const page = pageQuery(scope, slug)
  return useQuery({
    queryKey: options.fresh ? [...page.queryKey, 'fresh', mount] : page.queryKey,
    queryFn: page.queryFn,
    staleTime: options.fresh ? 0 : page.staleTime,
    // A fresh read is this mount's alone, and goes with it.
    ...(options.fresh ? { gcTime: 0 } : {}),
    enabled: !!slug,
  })
}

// How long the queries below count as fresh, as pageQuery's do: their route
// loaders start them beside the wiki's info, from the address alone, and the
// window keeps that answer when the view mounts. The wiki's websocket still
// invalidates each of them.
const ROUTE_FRESH = 30_000

// A list's paging by the server's cursor: the first page sends none, each one
// after sends the `next` the page before it answered, so a revision written
// while the list is read neither repeats a row nor drops one, as an offset
// did.
function paged(limit: number, cursor?: string) {
  return cursor ? { limit, cursor } : { limit }
}

/**
 * A page of a page's history: the first, or the one after `cursor`. The scope
 * is as pageQuery's.
 */
export function fetchPageHistory(
  scope: string,
  slug: string,
  limit = 50,
  cursor?: string
) {
  return requestHelpers.get<PageHistoryResponse>(
    scoped(scope, endpoints.wiki.pageHistory(slug)),
    { params: paged(limit, cursor) }
  )
}

/**
 * The first page of a page's history, as the history view asks for it and its
 * route's loader starts it; Load more reads the pages after it by cursor
 * (fetchPageHistory).
 */
export function pageHistoryQuery(scope: string, slug: string, limit = 50) {
  return queryOptions({
    queryKey: ['wiki', scope, 'page', slug, 'history', limit],
    queryFn: () => fetchPageHistory(scope, slug, limit),
    staleTime: ROUTE_FRESH,
  })
}

export function usePageHistory(slug: string, params?: { limit?: number }) {
  const scope = useWikiScope()
  return useQuery({
    ...pageHistoryQuery(scope, slug, params?.limit),
    enabled: !!slug,
  })
}

// The most revisions the history action sends in one answer.
const HISTORY_PAGE_MAXIMUM = 200

// Every version of a page that has a revision, newest first. The numbers have
// gaps, so they are read from the history rather than counted: deleting a page
// takes a version number and saves no revision. A history longer than one
// answer is read page by page, following each answer's cursor until one names
// none; an answer that adds nothing, or names the cursor it was asked with,
// also ends the walk, so a server repeating itself cannot hold it in a loop.
export function usePageVersions(slug: string, opts?: { enabled?: boolean }) {
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useQuery({
    queryKey: ['wiki', scope, 'page', slug, 'history', 'versions'],
    queryFn: async () => {
      const versions: number[] = []
      let cursor: string | undefined
      for (;;) {
        const answer = await requestHelpers.get<PageHistoryResponse>(
          e(endpoints.wiki.pageHistory(slug)),
          { params: paged(HISTORY_PAGE_MAXIMUM, cursor) }
        )
        const revisions = answer.revisions ?? []
        for (const revision of revisions) versions.push(revision.version)
        const next = answer.next
        if (!next || next === cursor || revisions.length === 0) {
          return versions
        }
        cursor = next
      }
    },
    enabled: (opts?.enabled ?? true) && !!slug,
  })
}

/** One version of a page, as the version view asks for it and its route's
 * loader starts it. */
export function pageRevisionQuery(
  scope: string,
  slug: string,
  version: number
) {
  return queryOptions({
    queryKey: ['wiki', scope, 'page', slug, 'revision', version],
    queryFn: () =>
      requestHelpers.get<PageRevisionResponse>(
        scoped(scope, endpoints.wiki.pageRevision(slug, version))
      ),
    staleTime: ROUTE_FRESH,
  })
}

export function usePageRevision(
  slug: string,
  version: number,
  opts?: { enabled?: boolean }
) {
  const scope = useWikiScope()
  return useQuery({
    ...pageRevisionQuery(scope, slug, version),
    enabled: (opts?.enabled ?? true) && !!slug && version > 0,
  })
}

// The one or two column choice for comparing versions. It is the person's
// preference, shared with projects and repositories, so it follows them
// between apps and devices. A reader who is not signed in has nowhere to keep
// it, and the choice lasts as long as the page.
export function useDiffStyle(): [
  DiffViewStyle,
  (style: DiffViewStyle) => void,
] {
  const e = useEntityEndpoint()
  const queryClient = useQueryClient()
  const [local, setLocal] = useState<DiffViewStyle>()
  const authenticated = useAuthStore((s) => s.isAuthenticated)
  const { data } = useQuery({
    queryKey: ['wiki', 'diff', 'preference'],
    queryFn: () =>
      requestHelpers.get<{ style: DiffViewStyle }>(
        e(endpoints.wiki.diffPreference)
      ),
    staleTime: Infinity,
    retry: false,
  })
  const save = useMutation({
    mutationFn: (style: DiffViewStyle) =>
      requestHelpers.post<{ style: DiffViewStyle }>(
        e(endpoints.wiki.diffPreferenceSet),
        { style }
      ),
    onSuccess: (answer) =>
      queryClient.setQueryData(['wiki', 'diff', 'preference'], answer),
  })
  const style = local ?? data?.style ?? 'unified'
  return [
    style,
    (next) => {
      setLocal(next)
      if (authenticated) save.mutate(next)
    },
  ]
}

// Page mutations

export function useEditPage() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation<
    MutationFnResult<PageEditResponse>,
    Error,
    {
      slug: string
      title: string
      content: string
      comment?: string
      original?: { title: string; content: string }
      // The version of the page the edit was made from: the server refuses
      // the save (409) when the page has moved on since. None for a new page.
      version?: number
    }
  >({
    mutationFn: async (data) => {
      if (data.original) {
        const titleSame = textUnchanged(data.title, data.original.title)
        const contentSame = data.content === data.original.content
        if (titleSame && contentSame) {
          return MUTATION_SKIPPED
        }
      }
      return requestHelpers.post<PageEditResponse>(
        e(endpoints.wiki.pageEdit(data.slug)),
        {
          title: data.title,
          content: data.content,
          comment: data.comment,
          ...(data.version ? { version: String(data.version) } : {}),
        }
      )
    },
    onSuccess: (result) => {
      if (isMutationSkipped(result)) return
      invalidatePage(queryClient, scope)
    },
  })
}

export function useCreatePage() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  return useMutation({
    mutationFn: (data: { slug: string; title: string; content?: string }) =>
      requestHelpers.post<NewPageResponse>(e(endpoints.wiki.newPage), data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki'] })
    },
  })
}

export function useRevertPage() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (data: { slug: string; version: number; comment?: string }) =>
      requestHelpers.post<PageRevertResponse>(
        e(endpoints.wiki.pageRevert(data.slug)),
        {
          version: data.version,
          comment: data.comment,
        }
      ),
    onSuccess: () => {
      invalidatePage(queryClient, scope)
    },
  })
}

export function useDeletePage() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (slug: string) =>
      requestHelpers.post<PageDeleteResponse>(
        e(endpoints.wiki.pageDelete(slug))
      ),
    onSuccess: () => {
      invalidatePage(queryClient, scope)
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'tags'] })
    },
  })
}

interface PageRenameResponse {
  renamed: Array<{ old: string; new: string }>
  links: { updated: number }
}

export function useRenamePage() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  return useMutation({
    mutationFn: (data: {
      slug: string
      newSlug: string
      redirects?: boolean
    }) =>
      requestHelpers.post<PageRenameResponse>(
        e(endpoints.wiki.pageRename(data.slug)),
        {
          slug: data.newSlug,
          redirects: data.redirects ? 'true' : 'false',
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki'] })
    },
  })
}

// Tags

/** The wiki's tags, as the tags view asks for them and its route's loader
 * starts them. */
export function tagsQuery(scope: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'tags'],
    queryFn: () =>
      requestHelpers.get<TagsResponse>(scoped(scope, endpoints.wiki.tags)),
    staleTime: ROUTE_FRESH,
  })
}

export function useTags() {
  return useQuery(tagsQuery(useWikiScope()))
}

/** The pages one tag is on, as the tag view asks for them and its route's
 * loader starts them. */
export function tagPagesQuery(scope: string, tag: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'tag', tag],
    queryFn: () =>
      requestHelpers.get<TagPagesResponse>(
        scoped(scope, endpoints.wiki.tagPages(tag))
      ),
    staleTime: ROUTE_FRESH,
  })
}

export function useTagPages(tag: string) {
  return useQuery({ ...tagPagesQuery(useWikiScope(), tag), enabled: !!tag })
}

// Recent changes

/** A page of the wiki's recent changes: the first, or the one after
 * `cursor`. */
export function fetchChanges(scope: string, limit = 50, cursor?: string) {
  return requestHelpers.get<ChangesResponse>(
    scoped(scope, endpoints.wiki.changes),
    { params: paged(limit, cursor) }
  )
}

/** The first page of the wiki's recent changes, as the changes view asks for
 * it and its route's loader starts it; Load more reads the pages after it by
 * cursor (fetchChanges). */
export function changesQuery(scope: string, limit = 50) {
  return queryOptions({
    queryKey: ['wiki', scope, 'changes', limit],
    queryFn: () => fetchChanges(scope, limit),
    staleTime: ROUTE_FRESH,
  })
}

export function useChanges(params?: { limit?: number }) {
  return useQuery(changesQuery(useWikiScope(), params?.limit))
}

export function useAddTag() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (data: { slug: string; tag: string }) =>
      requestHelpers.post<TagAddResponse>(e(endpoints.wiki.tagAdd(data.slug)), {
        tag: data.tag,
      }),
    onSuccess: (_, variables) => {
      invalidatePage(queryClient, scope)
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'tags'] })
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'tag', variables.tag],
      })
    },
  })
}

// The chip goes on the click and comes back if the server refuses; the
// caller says so.
export function useRemoveTag() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  const patch = optimistic(
    queryClient,
    ({ slug, tag }: { slug: string; tag: string }) => [
      {
        // A page opened through an old slug is cached under that slug, while
        // the chips name the page by its current one, so match either.
        filters: {
          queryKey: ['wiki', scope, 'page'],
          predicate: ({ queryKey, state }) =>
            queryKey.length === 4 &&
            (queryKey[3] === slug ||
              (state.data as PageResponse | undefined)?.page?.slug === slug),
        },
        update: (old: PageResponse | PageNotFoundResponse) =>
          'error' in old
            ? old
            : {
                ...old,
                page: {
                  ...old.page,
                  tags: old.page.tags.filter((other) => other !== tag),
                },
              },
      },
    ]
  )
  return useMutation({
    mutationFn: (data: { slug: string; tag: string }) =>
      requestHelpers.post<TagRemoveResponse>(
        e(endpoints.wiki.tagRemove(data.slug)),
        { tag: data.tag }
      ),
    onMutate: patch.onMutate,
    onError: (_error, _variables, context) => patch.rollback(context),
    onSuccess: (_, variables) => {
      invalidatePage(queryClient, scope)
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'tags'] })
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'tag', variables.tag],
      })
    },
  })
}

// Search

/** A search of the wiki, as the search view asks for it and its route's
 * loader starts it for the search the address names. */
export function searchQuery(scope: string, query: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'search', query],
    queryFn: () =>
      requestHelpers.get<SearchResponse>(scoped(scope, endpoints.wiki.search), {
        params: { q: query },
      }),
    staleTime: ROUTE_FRESH,
  })
}

export function useSearch(query: string) {
  return useQuery({
    ...searchQuery(useWikiScope(), query),
    enabled: query.length > 0,
  })
}

// Settings

export function useWikiSettings() {
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useQuery({
    queryKey: ['wiki', scope, 'settings'],
    queryFn: () =>
      requestHelpers.get<SettingsResponse>(e(endpoints.wiki.settings)),
  })
}

export function useSetWikiSetting() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (data: { name: string; value: string }) =>
      requestHelpers.post<SettingsSetResponse>(
        e(endpoints.wiki.settingsSet),
        data
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'settings'] })
      // Also invalidate info since home page setting affects sidebar URLs
      queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
    },
  })
}

// Sync (for subscriber wikis)

interface SyncWikiResponse {
  ok: boolean
  message: string
}

export function useSyncWiki() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  return useMutation({
    mutationFn: () =>
      requestHelpers.post<SyncWikiResponse>(e(endpoints.wiki.sync), {}),
    onSuccess: () => {
      // Invalidate all wiki data since sync updates everything
      queryClient.invalidateQueries({ queryKey: ['wiki'] })
    },
  })
}

interface DeleteWikiResponse {
  ok: boolean
  deleted: string
}

export function useDeleteWiki() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  return useMutation({
    mutationFn: () =>
      requestHelpers.post<DeleteWikiResponse>(e(endpoints.wiki.delete), {}),
    onSuccess: () => {
      // Invalidate rather than write: useWikiInfo keys as ['wiki','info',<id>]
      // and setQueryData is an exact-key write, so the fetched answer went to a
      // key nothing reads and every deletion paid for a wasted request.
      void queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
    },
  })
}

// Redirects

export function useRedirects() {
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useQuery({
    queryKey: ['wiki', scope, 'redirects'],
    queryFn: () =>
      requestHelpers.get<RedirectsResponse>(e(endpoints.wiki.redirects)),
  })
}

export function useSetRedirect() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (data: { source: string; target: string }) =>
      requestHelpers.post<RedirectSetResponse>(
        e(endpoints.wiki.redirectSet),
        data
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'redirects'] })
      // A page held as missing may now redirect.
      invalidatePage(queryClient, scope)
    },
  })
}

export function useDeleteRedirect() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (source: string) =>
      requestHelpers.post<RedirectDeleteResponse>(
        e(endpoints.wiki.redirectDelete),
        { source }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', scope, 'redirects'] })
      invalidatePage(queryClient, scope)
    },
  })
}

// Comments

/** A page's comments, as the comments view asks for them and its route's
 * loader starts them. */
export function pageCommentsQuery(scope: string, slug: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'comments', slug],
    queryFn: () =>
      requestHelpers.get<CommentsResponse>(
        scoped(scope, endpoints.wiki.pageComments(slug))
      ),
    staleTime: ROUTE_FRESH,
  })
}

export function usePageComments(slug: string) {
  return useQuery({
    ...pageCommentsQuery(useWikiScope(), slug),
    enabled: !!slug,
  })
}

export function useCreateComment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const { progress, upload } = useUploadProgress()
  const scope = useWikiScope()
  const mutation = useMutation({
    mutationFn: (data: {
      slug: string
      body: string
      parent?: string
      files?: FileList | File[]
    }) => {
      const formData = new FormData()
      formData.append('body', data.body)
      if (data.parent) formData.append('parent', data.parent)
      if (data.files) {
        Array.from(data.files).forEach((file) => {
          formData.append('files', file)
        })
      }
      const post = (onProgress?: (event: TransferProgress) => void) =>
        requestHelpers.post<CommentCreateResponse>(
          e(endpoints.wiki.commentCreate(data.slug)),
          formData,
          { onUploadProgress: onProgress }
        )
      // Only file-carrying comments track upload progress.
      const files = data.files ? Array.from(data.files) : []
      return files.length
        ? upload(post, { sizes: files.map((file) => file.size) })
        : post()
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'comments', variables.slug],
      })
      // Update comment count in page data
      invalidatePage(queryClient, scope)
    },
  })
  return { ...mutation, progress }
}

export function useEditComment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation<
    MutationFnResult<CommentEditResponse>,
    Error,
    {
      slug: string
      id: string
      body: string
      originalBody?: string
    }
  >({
    mutationFn: async (data) => {
      if (
        data.originalBody !== undefined &&
        textUnchanged(data.body, data.originalBody)
      ) {
        return MUTATION_SKIPPED
      }
      return requestHelpers.post<CommentEditResponse>(
        e(endpoints.wiki.commentEdit(data.slug)),
        { id: data.id, body: data.body }
      )
    },
    onSuccess: (result, variables) => {
      if (isMutationSkipped(result)) return
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'comments', variables.slug],
      })
    },
  })
}

export function useDeleteComment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (data: { slug: string; id: string }) =>
      requestHelpers.post<CommentDeleteResponse>(
        e(endpoints.wiki.commentDelete(data.slug)),
        { id: data.id }
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'comments', variables.slug],
      })
      invalidatePage(queryClient, scope)
    },
  })
}

// Attachments

/** The wiki's attachments, as the attachments view asks for them and its
 * route's loader starts them. */
export function attachmentsQuery(scope: string) {
  return queryOptions({
    queryKey: ['wiki', scope, 'attachments'],
    queryFn: () =>
      requestHelpers.get<AttachmentsResponse>(
        scoped(scope, endpoints.wiki.attachments)
      ),
    staleTime: ROUTE_FRESH,
  })
}

export function useAttachments() {
  return useQuery(attachmentsQuery(useWikiScope()))
}

export function useUploadAttachment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const { progress, upload } = useUploadProgress()
  const scope = useWikiScope()
  const mutation = useMutation({
    mutationFn: (files: FileList | File[]) => {
      const picked = Array.from(files)
      const formData = new FormData()
      picked.forEach((file) => {
        formData.append('files', file)
      })
      return upload(
        (onProgress) =>
          requestHelpers.post<AttachmentUploadResponse>(
            e(endpoints.wiki.attachmentUpload),
            formData,
            {
              onUploadProgress: onProgress,
              mochi: {
                showGlobalErrorToast: false,
              },
            }
          ),
        { sizes: picked.map((file) => file.size) }
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'attachments'],
      })
    },
  })
  return { ...mutation, progress }
}

// The caption shows as soon as the editor closes and goes back if the
// server refuses; the caller says so.
export function useUpdateAttachment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  const patch = optimistic(
    queryClient,
    ({ id, caption }: { id: string; caption: string }) => [
      {
        filters: { queryKey: ['wiki', scope, 'attachments'], exact: true },
        update: (old: AttachmentsResponse) => ({
          ...old,
          attachments: old.attachments.map((attachment) =>
            attachment.id === id ? { ...attachment, caption } : attachment
          ),
        }),
      },
    ]
  )
  return useMutation({
    mutationFn: ({ id, caption }: { id: string; caption: string }) =>
      requestHelpers.post<AttachmentUpdateResponse>(
        e(endpoints.wiki.attachmentUpdate),
        { id, caption }
      ),
    onMutate: patch.onMutate,
    onError: (_error, _variables, context) => patch.rollback(context),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'attachments'],
      })
    },
  })
}

export function useDeleteAttachment() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  const scope = useWikiScope()
  return useMutation({
    mutationFn: (id: string) =>
      requestHelpers.post<AttachmentDeleteResponse>(
        e(endpoints.wiki.attachmentDelete),
        { id }
      ),
    onMutate: async (id: string) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({
        queryKey: ['wiki', scope, 'attachments'],
      })

      // Snapshot the previous value
      const previous = queryClient.getQueryData<AttachmentsResponse>([
        'wiki',
        scope,
        'attachments',
      ])

      // Optimistically remove the attachment
      if (previous) {
        queryClient.setQueryData<AttachmentsResponse>(
          ['wiki', scope, 'attachments'],
          {
            attachments: previous.attachments.filter((a) => a.id !== id),
          }
        )
      }

      return { previous }
    },
    onError: (_err, _id, context) => {
      // Roll back on error
      if (context?.previous) {
        queryClient.setQueryData(
          ['wiki', scope, 'attachments'],
          context.previous
        )
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: ['wiki', scope, 'attachments'],
      })
      // The server rewrites every page that embedded the attachment.
      invalidatePage(queryClient, scope)
    },
  })
}

// Access Control

// User/Group search (via People app)

interface UserSearchResult {
  id: string
  name: string
}

interface UserSearchResponse {
  results: UserSearchResult[]
}

export function useUserSearch(query: string) {
  return useQuery({
    queryKey: ['users', 'search', query],
    queryFn: async () => {
      const formData = new URLSearchParams()
      formData.append('search', query)
      return wikisRequest.post<UserSearchResponse>(
        endpoints.users.search,
        formData.toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      )
    },
    enabled: query.length >= 1,
  })
}

interface Group {
  id: string
  name: string
  description?: string
}

interface GroupListResponse {
  groups: Group[]
}

export function useGroups() {
  return useQuery({
    queryKey: ['groups', 'list'],
    queryFn: () => wikisRequest.get<GroupListResponse>(endpoints.groups.list),
  })
}

// Replicas

export interface Replica {
  id: string
  name: string
  subscribed: number
  seen: number
  synced: number
}

// Create a new wiki

interface CreateWikiResponse {
  id: string
  name: string
  home: string
  fingerprint?: string
}

export function useCreateWiki() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { name: string; privacy?: string }) =>
      // Use wikisRequest to ensure class-level action is called even when in entity context
      wikisRequest.post<CreateWikiResponse>(endpoints.wiki.create, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
    },
  })
}

// Join a remote wiki

interface JoinWikiResponse {
  id: string
  name: string
  fingerprint: string
  home: string
  message: string
}

type JoinWikiMutation = {
  mutateAsync: (args: {
    target: string
    server?: string
    peer?: string
  }) => Promise<JoinWikiResponse>
}

/** Join with server; on 502 retry without server (same as find page). */
export async function joinWikiWithRetry(
  joinWiki: JoinWikiMutation,
  target: string,
  server?: string,
  peer?: string
): Promise<JoinWikiResponse> {
  try {
    return await joinWiki.mutateAsync({ target, server, peer })
  } catch (error) {
    const status = (error as { status?: number })?.status
    if (status === 502 && (server || peer)) {
      return await joinWiki.mutateAsync({ target })
    }
    throw error
  }
}

export function useJoinWiki() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      target,
      server,
      peer,
    }: {
      target: string
      server?: string
      peer?: string
    }) =>
      // Use wikisRequest to ensure class-level action is called even when in entity context
      wikisRequest.post<JoinWikiResponse>(endpoints.wiki.join, {
        target,
        server,
        peer,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
    },
  })
}

// Unsubscribe from a wiki (removes local copy)

interface UnsubscribeWikiResponse {
  ok: boolean
  message: string
}

export function useUnsubscribeWiki() {
  const queryClient = useQueryClient()
  const e = useEntityEndpoint()
  return useMutation({
    mutationFn: () =>
      requestHelpers.post<UnsubscribeWikiResponse>(
        e(endpoints.wiki.unsubscribe),
        {}
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wiki', 'info'] })
    },
  })
}

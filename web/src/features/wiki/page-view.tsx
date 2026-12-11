// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { type MouseEvent, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import type { WikiPage } from '@/types/wiki'
import { t } from '@lingui/core/macro'
import { Trans } from '@lingui/react/macro'
import {
  Button,
  EmptyState,
  PageUtilityBar,
  useFormat,
  Skeleton,
  Separator,
  cn,
} from '@mochi/web'
import {
  ChevronDown,
  Plus,
  FileQuestion,
  History,
  ListTree,
} from 'lucide-react'
import { useWikiBaseURLOptional } from '@/context/wiki-base-url-context'
import { usePermissions } from '@/context/wiki-context'
import { MarkdownContent } from './markdown-content'
import { extractTocHeadings, type TocHeading } from './markdown-content.utils'
import { TagManager } from './tag-manager'

interface PageViewProps {
  page: WikiPage
  missingLinks?: string[]
  // Set in class context (/wikis/$wikiId/...) so tag links stay entity-scoped
  wikiId?: string
}

function findScrollParent(element: HTMLElement | null): HTMLElement | Window {
  let parent = element?.parentElement

  while (parent) {
    const style = window.getComputedStyle(parent)
    if (/(auto|scroll)/.test(style.overflowY)) {
      return parent
    }
    parent = parent.parentElement
  }

  return window
}

function TableOfContents({
  headings,
  activeHeadingId,
  onHeadingClick,
  currentPathWithQuery,
  mobile = false,
}: {
  headings: TocHeading[]
  activeHeadingId?: string
  onHeadingClick?: (event: MouseEvent<HTMLAnchorElement>, id: string) => void
  currentPathWithQuery: string
  mobile?: boolean
}) {
  const content = (
    <nav aria-label={t`Table of contents`} className='space-y-1'>
      {headings.map((heading) => (
        <a
          key={heading.id}
          href={`${currentPathWithQuery}#${heading.id}`}
          onClick={(event) => onHeadingClick?.(event, heading.id)}
          aria-current={activeHeadingId === heading.id ? 'location' : undefined}
          className={cn(
            'text-muted-foreground hover:text-foreground block truncate rounded-md px-2 py-1 text-sm transition-colors',
            activeHeadingId === heading.id &&
              'text-foreground bg-primary/10 font-medium',
            heading.level === 3 && 'ps-5',
            heading.level === 4 && 'ps-8'
          )}
        >
          {heading.text}
        </a>
      ))}
    </nav>
  )

  if (mobile) {
    return (
      <PageUtilityBar
        compact
        className='mb-4 lg:hidden'
        contentClassName='w-full min-h-0 px-0 py-0'
      >
        <details className='group w-full'>
          <summary className='flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4'>
            <span className='flex items-center gap-2 text-sm font-medium'>
              <ListTree className='text-muted-foreground size-4' />
              <Trans>On this page</Trans>
            </span>
            <ChevronDown className='text-muted-foreground size-4 transition-transform group-open:rotate-180' />
          </summary>
          <div className='border-t px-4 py-2'>{content}</div>
        </details>
      </PageUtilityBar>
    )
  }

  return (
    <aside className='hidden lg:block'>
      <div className='bg-surface-1 sticky top-20 rounded-lg border p-3'>
        <p className='mb-2 flex items-center gap-2 text-sm font-semibold'>
          <ListTree className='text-muted-foreground size-4' />
          <Trans>On this page</Trans>
        </p>
        {content}
      </div>
    </aside>
  )
}

export function PageView({ page, missingLinks, wikiId }: PageViewProps) {
  const { formatTimestamp } = useFormat()
  const headings = extractTocHeadings(page.content)
  // A list of one heading gives nothing to jump between, so the panel needs
  // at least two to be worth its column. Headings keep their anchors either
  // way.
  const hasToc = headings.length > 1
  const currentPathWithQuery = `${window.location.pathname}${window.location.search}`
  const [activeHeadingId, setActiveHeadingId] = useState<string | undefined>(
    headings[0]?.id
  )

  useEffect(() => {
    setActiveHeadingId(headings[0]?.id)
  }, [headings])

  useEffect(() => {
    if (!hasToc) {
      return
    }

    const headingIds = headings.map((heading) => heading.id)
    const headingElements = headingIds
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null)

    const syncFromHash = () => {
      const hashId = window.location.hash.replace(/^#/, '')
      if (hashId && headingIds.includes(hashId)) {
        setActiveHeadingId(hashId)
      }
    }

    const updateActiveHeadingFromScroll = () => {
      if (headingElements.length === 0) {
        return
      }

      const viewportLimit = Math.max(180, window.innerHeight * 0.8)
      const visibleHeadings = headingElements.filter((heading) => {
        const top = heading.getBoundingClientRect().top
        return top >= 0 && top <= viewportLimit
      })

      if (visibleHeadings.length > 0) {
        setActiveHeadingId(visibleHeadings[visibleHeadings.length - 1].id)
        return
      }

      const activationOffset = 120
      let currentId = headingElements[0].id

      for (const heading of headingElements) {
        if (heading.getBoundingClientRect().top - activationOffset <= 0) {
          currentId = heading.id
        } else {
          break
        }
      }

      setActiveHeadingId(currentId)
    }

    syncFromHash()
    updateActiveHeadingFromScroll()

    if (headingElements.length === 0) {
      window.addEventListener('hashchange', syncFromHash)
      return () => {
        window.removeEventListener('hashchange', syncFromHash)
      }
    }

    const scrollParent = findScrollParent(headingElements[0])
    const scrollTarget = scrollParent === window ? window : scrollParent

    scrollTarget.addEventListener('scroll', updateActiveHeadingFromScroll, {
      passive: true,
    })
    window.addEventListener('resize', updateActiveHeadingFromScroll)

    window.addEventListener('hashchange', syncFromHash)

    return () => {
      scrollTarget.removeEventListener('scroll', updateActiveHeadingFromScroll)
      window.removeEventListener('resize', updateActiveHeadingFromScroll)
      window.removeEventListener('hashchange', syncFromHash)
    }
  }, [hasToc, headings])

  const handleTocHeadingClick = (
    event: MouseEvent<HTMLAnchorElement>,
    headingId: string
  ) => {
    event.preventDefault()

    const targetHeading = document.getElementById(headingId)
    if (!targetHeading) {
      return
    }

    setActiveHeadingId(headingId)
    targetHeading.scrollIntoView({ behavior: 'auto', block: 'start' })
    window.history.replaceState(
      null,
      '',
      `${currentPathWithQuery}#${headingId}`
    )
  }

  return (
    <article className='space-y-5'>
      <div
        className={cn(
          'grid gap-8',
          hasToc && 'lg:grid-cols-[minmax(0,1fr)_240px]'
        )}
      >
        <div className='min-w-0'>
          {hasToc && (
            <TableOfContents
              headings={headings}
              activeHeadingId={activeHeadingId}
              onHeadingClick={handleTocHeadingClick}
              currentPathWithQuery={currentPathWithQuery}
              mobile
            />
          )}

          <MarkdownContent
            content={page.content}
            missingLinks={missingLinks}
            className='max-w-[80ch]'
            toc
          />
        </div>

        {hasToc && (
          <TableOfContents
            headings={headings}
            activeHeadingId={activeHeadingId}
            onHeadingClick={handleTocHeadingClick}
            currentPathWithQuery={currentPathWithQuery}
          />
        )}
      </div>

      <Separator />

      <footer className='bg-surface-1 flex flex-wrap items-center justify-between gap-4 rounded-lg border px-3 py-2'>
        <TagManager slug={page.slug} tags={page.tags} wikiId={wikiId} />

        <div className='text-muted-foreground flex items-center gap-2 text-xs'>
          <span className='bg-background text-foreground rounded border px-1.5 py-0.5 font-mono'>
            {/* jsx-text-ok: version marker in a monospace badge, not prose */}v
            {page.version}
          </span>
          <time dateTime={new Date(page.updated * 1000).toISOString()}>
            <Trans>Updated {formatTimestamp(page.updated)}</Trans>
          </time>
        </div>
      </footer>
    </article>
  )
}

interface PageNotFoundProps {
  slug: string
  wikiId?: string
  /** A page was deleted here: its history is offered, to restore it from. */
  deleted?: boolean
}

export function PageNotFound({
  slug,
  wikiId: wikiIdProp,
  deleted = false,
}: PageNotFoundProps) {
  // Get permissions from WikiContext (entity context) or WikiBaseURLContext ($wikiId context)
  const wikiContextPermissions = usePermissions()
  const wikiBaseURLContext = useWikiBaseURLOptional()
  const permissions = wikiBaseURLContext?.permissions ?? wikiContextPermissions

  // Only use wikiId routes if explicitly passed (class context like /wikis/$wikiId/...)
  // In entity context (/<entity>/...), the basepath already includes the entity, so use $page routes
  const wikiId = wikiIdProp

  return (
    <EmptyState
      icon={FileQuestion}
      title={t`Page not found`}
      description={t`The page "${slug}" does not exist yet.`}
    >
      {permissions.edit && (
        <Button asChild>
          {wikiId ? (
            <Link
              preload={false}
              to='/$wikiId/$page/edit'
              params={{ wikiId, page: slug }}
            >
              <Plus className='me-2 h-4 w-4' />
              <Trans>Create this page</Trans>
            </Link>
          ) : (
            <Link preload={false} to='/$page/edit' params={{ page: slug }}>
              <Plus className='me-2 h-4 w-4' />
              <Trans>Create this page</Trans>
            </Link>
          )}
        </Button>
      )}
      {permissions.edit && deleted && (
        <Button asChild variant='outline'>
          {wikiId ? (
            <Link
              preload={false}
              to='/$wikiId/$page/history'
              params={{ wikiId, page: slug }}
            >
              <History className='me-2 h-4 w-4' />
              <Trans>History</Trans>
            </Link>
          ) : (
            <Link preload={false} to='/$page/history' params={{ page: slug }}>
              <History className='me-2 h-4 w-4' />
              <Trans>History</Trans>
            </Link>
          )}
        </Button>
      )}
    </EmptyState>
  )
}

export function PageViewSkeleton() {
  return (
    <article className='space-y-4'>
      <div className='grid gap-8 lg:grid-cols-[minmax(0,1fr)_240px]'>
        <div className='space-y-4'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-3/4' />
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-5/6' />
        </div>
        <aside className='hidden lg:block'>
          <div className='space-y-2 rounded-lg border p-3'>
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-3 w-full' />
            <Skeleton className='h-3 w-5/6' />
            <Skeleton className='h-3 w-4/6' />
          </div>
        </aside>
      </div>
      <Separator />
      <Skeleton className='h-5 w-24' />
    </article>
  )
}

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import type { Change } from '@/types/wiki'
import { t } from '@lingui/core/macro'
import { Trans } from '@lingui/react/macro'
import {
  EntityAvatar,
  useFormat,
  Separator,
  Skeleton,
  EmptyState,
  GeneralError,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Button,
} from '@mochi/web'
import { History } from 'lucide-react'
import { asset, revisionAssets, revisionAvatars } from './author-assets'

interface ChangesListProps {
  // Every change read so far, earlier pages first
  changes: Change[]
  // The wiki segment of a class-context route, for its links
  wikiId?: string
  // The wiki segment authors' avatars are asked for under (revisionAssets),
  // in either context; the links' wikiId where not given
  assets?: string
  // Another page follows the changes read: the server named its cursor
  hasMore?: boolean
  onLoadMore?: () => void
  // The next page is being read
  loading?: boolean
  // Why the next page could not be read, and how to ask for it again
  failure?: unknown
  retry?: () => void
  retrying?: boolean
}

export function ChangesList({
  changes,
  wikiId,
  assets: assetsWiki,
  hasMore = false,
  onLoadMore,
  loading,
  failure,
  retry,
  retrying,
}: ChangesListProps) {
  const { formatTimestamp } = useFormat()
  const assets = assetsWiki ?? wikiId
  // One avatar address per author across the list (revisionAvatars).
  const avatars = useMemo(
    () =>
      assets ? revisionAvatars(assets, changes) : new Map<string, string>(),
    [assets, changes]
  )
  return (
    <div className='space-y-6'>
      <p className='text-muted-foreground'>
        <Trans>Recent edits across all pages in this wiki.</Trans>
      </p>

      <Separator />

      {/* Changes table */}
      {changes.length === 0 ? (
        <div className='py-12'>
          <EmptyState
            icon={History}
            title={t`No changes yet`}
            description={t`Changes will appear here when pages are edited.`}
          />
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <Trans>Page</Trans>
              </TableHead>
              <TableHead>
                <Trans>Version</Trans>
              </TableHead>
              <TableHead>
                <Trans>Author</Trans>
              </TableHead>
              <TableHead>
                <Trans>Date</Trans>
              </TableHead>
              <TableHead>
                <Trans>Comment</Trans>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changes.map((change) => {
              // A name the server could not resolve reads as unknown, never
              // as the author's entity id.
              const authorLabel = change.name || t`Unknown`
              return (
                <TableRow key={change.id}>
                  <TableCell>
                    {wikiId ? (
                      <Link
                        preload={false}
                        to='/$wikiId/$page'
                        params={{ wikiId, page: change.slug }}
                        className='font-medium hover:underline'
                      >
                        {change.title}
                      </Link>
                    ) : (
                      <Link
                        preload={false}
                        to='/$page'
                        params={{ page: change.slug }}
                        className='font-medium hover:underline'
                      >
                        {change.title}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell className='font-mono'>{change.version}</TableCell>
                  <TableCell className='text-muted-foreground'>
                    <span className='inline-flex items-center gap-2'>
                      <EntityAvatar
                        src={
                          assets
                            ? asset(
                                avatars.get(change.author) ??
                                  revisionAssets(assets, change.id),
                                'avatar'
                              )
                            : undefined
                        }
                        styleUrl={
                          assets
                            ? asset(
                                avatars.get(change.author) ??
                                  revisionAssets(assets, change.id),
                                'style'
                              )
                            : undefined
                        }
                        fingerprint={assets ? undefined : change.author}
                        seed={change.author}
                        name={authorLabel}
                        size='xs'
                      />
                      <span>{authorLabel}</span>
                    </span>
                  </TableCell>
                  <TableCell className='text-muted-foreground'>
                    {formatTimestamp(change.created)}
                  </TableCell>
                  <TableCell className='text-muted-foreground max-w-48 truncate'>
                    {change.comment || '-'}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      {failure ? (
        <GeneralError
          error={failure}
          minimal
          mode='inline'
          reset={retry}
          retrying={retrying}
        />
      ) : (
        hasMore &&
        onLoadMore && (
          <div className='flex justify-center pt-4'>
            <Button
              variant='outline'
              size='sm'
              onClick={onLoadMore}
              loading={loading}
            >
              <Trans>Load more</Trans>
            </Button>
          </div>
        )
      )}
    </div>
  )
}

export function ChangesListSkeleton() {
  return (
    <div className='space-y-6'>
      <Skeleton className='h-5 w-64' />
      <Separator />
      <div className='space-y-2'>
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <Skeleton key={i} className='h-12 w-full' />
        ))}
      </div>
    </div>
  )
}

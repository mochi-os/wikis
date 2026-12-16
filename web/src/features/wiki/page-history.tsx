// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import type { Revision } from '@/types/wiki'
import { t } from '@lingui/core/macro'
import { Trans } from '@lingui/react/macro'
import {
  Button,
  EntityAvatar,
  EmptyState,
  GeneralError,
  useFormat,
  Separator,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@mochi/web'
import { Eye, History, RotateCcw } from 'lucide-react'
import { asset, revisionAssets, revisionAvatars } from './author-assets'

interface PageHistoryProps {
  slug: string
  // Every revision read so far, earlier pages first
  revisions: Revision[]
  // The page's own version, which no row offers a revert to; 0 on a deleted
  // page, whose every revision can restore it
  currentVersion: number
  // The page is deleted: the header says so in place of a version
  deleted?: boolean
  // The reader may edit, so may revert; a reader who may not is offered no
  // revert, which the server would refuse
  canRevert?: boolean
  // The wiki segment of a class-context route, for its links
  wikiId?: string
  // The wiki segment authors' avatars are asked for under (revisionAssets),
  // in either context; the links' wikiId where not given
  assets?: string
  // Another page follows the revisions read: the server named its cursor
  hasMore?: boolean
  onLoadMore?: () => void
  // The next page is being read
  loading?: boolean
  // Why the next page could not be read, and how to ask for it again
  failure?: unknown
  retry?: () => void
  retrying?: boolean
}

export function PageHistory({
  slug,
  revisions,
  currentVersion,
  deleted = false,
  canRevert = false,
  wikiId,
  assets: assetsWiki,
  hasMore = false,
  onLoadMore,
  loading,
  failure,
  retry,
  retrying,
}: PageHistoryProps) {
  const { formatTimestamp } = useFormat()
  const assets = assetsWiki ?? wikiId
  // One avatar address per author across the list (revisionAvatars).
  const avatars = useMemo(
    () =>
      assets ? revisionAvatars(assets, revisions) : new Map<string, string>(),
    [assets, revisions]
  )
  return (
    <div className='space-y-6'>
      <p className='text-muted-foreground'>
        {deleted ? (
          <Trans>
            Viewing history for <strong>{slug}</strong>, which has been deleted
          </Trans>
        ) : (
          <Trans>
            Viewing history for <strong>{slug}</strong>, current version{' '}
            {currentVersion}
          </Trans>
        )}
      </p>

      <Separator />

      {/* Revisions table */}
      {revisions.length === 0 ? (
        <EmptyState
          icon={History}
          title={t`No revisions found`}
          className='py-8'
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className='w-20'>
                <Trans>Version</Trans>
              </TableHead>
              <TableHead>
                <Trans>Title</Trans>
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
              <TableHead className='w-32'>
                <Trans>Actions</Trans>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {revisions.map((revision) => {
              // A name the server could not resolve reads as unknown, never
              // as the author's entity id.
              const authorLabel = revision.name || t`Unknown`
              return (
                <TableRow key={revision.id}>
                  <TableCell className='font-mono'>
                    {wikiId ? (
                      <Link
                        preload={false}
                        to='/$wikiId/$page/history/$version'
                        params={{
                          wikiId,
                          page: slug,
                          version: String(revision.version),
                        }}
                        className='text-primary hover:underline'
                      >
                        {revision.version}
                      </Link>
                    ) : (
                      <Link
                        preload={false}
                        to='/$page/history/$version'
                        params={{
                          page: slug,
                          version: String(revision.version),
                        }}
                        className='text-primary hover:underline'
                      >
                        {revision.version}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>
                    {wikiId ? (
                      <Link
                        preload={false}
                        to='/$wikiId/$page/history/$version'
                        params={{
                          wikiId,
                          page: slug,
                          version: String(revision.version),
                        }}
                        className='text-primary hover:underline'
                      >
                        {revision.title}
                      </Link>
                    ) : (
                      <Link
                        preload={false}
                        to='/$page/history/$version'
                        params={{
                          page: slug,
                          version: String(revision.version),
                        }}
                        className='text-primary hover:underline'
                      >
                        {revision.title}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell className='text-muted-foreground'>
                    <span className='inline-flex items-center gap-2'>
                      <EntityAvatar
                        src={
                          assets
                            ? asset(
                                avatars.get(revision.author) ??
                                  revisionAssets(assets, revision.id),
                                'avatar'
                              )
                            : undefined
                        }
                        styleUrl={
                          assets
                            ? asset(
                                avatars.get(revision.author) ??
                                  revisionAssets(assets, revision.id),
                                'style'
                              )
                            : undefined
                        }
                        fingerprint={assets ? undefined : revision.author}
                        seed={revision.author}
                        name={authorLabel}
                        size='xs'
                      />
                      <span>{authorLabel}</span>
                    </span>
                  </TableCell>
                  <TableCell className='text-muted-foreground'>
                    {formatTimestamp(revision.created)}
                  </TableCell>
                  <TableCell className='text-muted-foreground max-w-48 truncate'>
                    {revision.comment || '-'}
                  </TableCell>
                  <TableCell>
                    <div className='flex gap-1'>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant='ghost'
                            size='icon'
                            asChild
                            aria-label={t({
                              message: 'View',
                              context: 'action',
                            })}
                          >
                            {wikiId ? (
                              <Link
                                preload={false}
                                to='/$wikiId/$page/history/$version'
                                params={{
                                  wikiId,
                                  page: slug,
                                  version: String(revision.version),
                                }}
                              >
                                <Eye className='h-4 w-4' />
                              </Link>
                            ) : (
                              <Link
                                preload={false}
                                to='/$page/history/$version'
                                params={{
                                  page: slug,
                                  version: String(revision.version),
                                }}
                              >
                                <Eye className='h-4 w-4' />
                              </Link>
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t({ message: 'View', context: 'action' })}
                        </TooltipContent>
                      </Tooltip>
                      {canRevert && revision.version !== currentVersion && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant='ghost'
                              size='icon'
                              asChild
                              aria-label={t`Revert to this version`}
                            >
                              {wikiId ? (
                                <Link
                                  preload={false}
                                  to='/$wikiId/$page/revert'
                                  params={{ wikiId, page: slug }}
                                  search={{ version: revision.version }}
                                >
                                  <RotateCcw className='h-4 w-4' />
                                </Link>
                              ) : (
                                <Link
                                  preload={false}
                                  to='/$page/revert'
                                  params={{ page: slug }}
                                  search={{ version: revision.version }}
                                >
                                  <RotateCcw className='h-4 w-4' />
                                </Link>
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t`Revert to this version`}</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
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

export function PageHistorySkeleton() {
  return (
    <div className='space-y-6'>
      <Skeleton className='h-5 w-64' />
      <Separator />
      <div className='space-y-2'>
        {[1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className='h-12 w-full' />
        ))}
      </div>
    </div>
  )
}

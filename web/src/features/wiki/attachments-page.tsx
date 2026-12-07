// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState, useRef, useMemo } from 'react'
import type { Attachment } from '@/types/wiki'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  toast,
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  ConfirmDialog,
  EmptyState,
  GeneralError,
  ImageLightbox,
  type LightboxMedia,
  useLightboxHash,
  Input,
  Skeleton,
  Separator,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useFormat,
  getFileIcon,
  isImage,
  isVideo,
  getErrorMessage,
  AssetImage,
  AttachmentCaptionDialog,
  shellClipboardWrite,
  shellDownload,
  naturalCompare,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  UploadProgress,
} from '@mochi/web'
import {
  Upload,
  Trash2,
  Copy,
  Captions,
  Check,
  Search,
  Grid3X3,
  List,
  ArrowUpDown,
  X,
  Image,
  Download,
  ExternalLink,
} from 'lucide-react'
import {
  useWikiBaseURL,
  useWikiBaseURLOptional,
} from '@/context/wiki-base-url-context'
import { usePermissions } from '@/context/wiki-context'
import {
  useAttachments,
  useUploadAttachment,
  useUpdateAttachment,
  useDeleteAttachment,
} from '@/hooks/use-wiki'
import {
  ATTACHMENT_ACCEPT,
  useAttachmentUploadMessages,
} from './attachment-upload'
import { attachmentAddress, attachmentMarkdown } from './attachment-url'

type ViewMode = 'grid' | 'list'
type FilterType = 'all' | 'images' | 'documents'

// An attachment a browser shows, which opens in the viewer; core serves any
// other to save.
function viewable(attachment: Attachment): boolean {
  return isImage(attachment.type) || isVideo(attachment.type)
}
type SortBy = 'name' | 'date' | 'size'
const EMPTY_ATTACHMENTS: Attachment[] = []

export function AttachmentsPage() {
  const { t } = useLingui()
  const { validate, describe } = useAttachmentUploadMessages()
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [filterType, setFilterType] = useState<FilterType>('all')
  const [sortBy, setSortBy] = useState<SortBy>('date')
  const [searchQuery, setSearchQuery] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Attachment | null>(null)
  const [captioning, setCaptioning] = useState<Attachment | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { data, isLoading, error, refetch } = useAttachments()
  const uploadMutation = useUploadAttachment()
  const updateMutation = useUpdateAttachment()
  const deleteMutation = useDeleteAttachment()
  const wikiContext = useWikiBaseURLOptional()
  const baseURL = wikiContext?.baseURL ?? ''
  // What the server lets this reader do here: uploading and captioning take
  // edit, deleting takes delete. A reader still copies and opens files.
  const shellPermissions = usePermissions()
  const permissions = wikiContext?.permissions ?? shellPermissions
  const editable = permissions.edit
  const deletable = permissions.delete

  const attachments = data?.attachments ?? EMPTY_ATTACHMENTS

  // Filter and sort attachments
  const filteredAttachments = useMemo(() => {
    let result = [...attachments]

    // Apply search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(
        (a) =>
          a.name.toLowerCase().includes(query) ||
          a.caption?.toLowerCase().includes(query)
      )
    }

    // Apply type filter
    if (filterType === 'images') {
      result = result.filter((a) => isImage(a.type))
    } else if (filterType === 'documents') {
      result = result.filter((a) => !isImage(a.type))
    }

    // Apply sorting
    result.sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return naturalCompare(a.name, b.name)
        case 'date':
          return b.created - a.created
        case 'size':
          return b.size - a.size
        default:
          return 0
      }
    })

    return result
  }, [attachments, searchQuery, filterType, sortBy])

  const handleUpload = (files: FileList | File[]) => {
    const fileArray = Array.from(files)
    if (fileArray.length === 0) {
      return
    }

    const refusal = validate(fileArray)
    if (refusal) {
      setUploadError(refusal)
      return
    }

    setUploadError(null)
    const fileCount = fileArray.length
    uploadMutation.mutate(fileArray, {
      onSuccess: () => {
        setUploadError(null)
        toast.success(
          plural(fileCount, {
            one: '# file uploaded',
            other: '# files uploaded',
          })
        )
      },
      onError: (error) => {
        setUploadError(describe(error))
      },
    })
  }

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files) {
      handleUpload(files)
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  // A reader cannot upload, so the zone refuses a drop. The drag is still
  // taken, or the browser would open the dropped file in place of the page.
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    if (!editable) {
      e.dataTransfer.dropEffect = 'none'
      return
    }
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (!editable) return
    const files = e.dataTransfer.files
    if (files.length > 0) {
      handleUpload(files)
    }
  }

  const handleCopy = (attachment: Attachment) => {
    const markdown = attachmentMarkdown(attachment)

    void shellClipboardWrite(markdown).then((ok) => {
      if (ok) {
        setCopiedId(attachment.id)
        toast.success(t`Embed link copied`)
        setTimeout(() => setCopiedId(null), 2000)
      } else {
        toast.error(t`Failed to copy`)
      }
    })
  }

  const handleDelete = (attachment: Attachment) => {
    setPendingDelete(attachment)
  }

  const saveCaption = (attachment: Attachment, caption: string) => {
    setCaptioning(null)
    if (caption === (attachment.caption ?? '')) return
    // The error comes from the promise, not from onError: a second call on
    // this hook, or leaving the page, drops the first call's callbacks, while
    // the change it showed is still put back.
    void updateMutation
      .mutateAsync({ id: attachment.id, caption })
      .catch((error) => {
        toast.error(getErrorMessage(error, t`Failed to save caption`))
      })
  }

  const confirmDelete = () => {
    if (!pendingDelete) return
    const attachment = pendingDelete
    deleteMutation.mutate(attachment.id, {
      onSuccess: () => {
        toast.success(t`Attachment deleted`)
        setPendingDelete(null)
      },
      onError: (error) => {
        toast.error(getErrorMessage(error, t`Failed to delete attachment`))
        setPendingDelete(null)
      },
    })
  }

  const imageCount = attachments.filter((a) => isImage(a.type)).length
  const documentCount = attachments.length - imageCount
  const files = plural(attachments.length, { one: '# file', other: '# files' })
  const images = plural(imageCount, { one: '# image', other: '# images' })
  const documents = plural(documentCount, {
    one: '# document',
    other: '# documents',
  })

  // Build lightbox media from the filtered attachments a browser shows,
  // images and videos, each that has an address
  const imageAttachments = filteredAttachments.flatMap((a) => {
    const url = viewable(a) ? attachmentAddress(baseURL, a.id) : undefined
    return url === undefined ? [] : [{ ...a, url }]
  })
  const lightboxMedia: LightboxMedia[] = imageAttachments.map((a) => ({
    id: a.id,
    name: a.name,
    url: a.url,
    type: isVideo(a.type) ? ('video' as const) : ('image' as const),
    caption: a.caption,
  }))

  const {
    open: lightboxOpen,
    currentIndex,
    openLightbox,
    closeLightbox,
    setCurrentIndex,
  } = useLightboxHash(lightboxMedia)

  // Map image attachment ID to lightbox index for click handling
  const imageLightboxIndex = new Map(imageAttachments.map((a, i) => [a.id, i]))

  const handleOpen = (attachment: Attachment) => {
    const index = imageLightboxIndex.get(attachment.id)
    if (index !== undefined) {
      openLightbox(index)
    } else {
      // Non-image: saved through the shell, which fetches it with the token
      // in a header. Opened in a tab, the address carried the asset token.
      const address = attachmentAddress(baseURL, attachment.id)
      if (address) void shellDownload(address, attachment.name) // method-ok: an attachment's address, an asset route
    }
  }

  return (
    <div className='space-y-6'>
      {/* Upload + stats */}
      <div className='flex items-center justify-between gap-4'>
        <p className='text-muted-foreground text-sm'>
          <Trans>
            {files} ({images}, {documents})
          </Trans>
        </p>
        {editable && (
          <div>
            <input
              ref={fileInputRef}
              type='file'
              multiple
              onChange={handleFileInput}
              className='hidden'
              accept={ATTACHMENT_ACCEPT}
            />
            <Button
              onClick={() => fileInputRef.current?.click()}
              loading={uploadMutation.isPending}
              icon={<Upload className='me-2 h-4 w-4' />}
            >
              <Trans>Upload files</Trans>
            </Button>
          </div>
        )}
      </div>

      <UploadProgress progress={uploadMutation.progress} />

      {uploadError ? (
        <Alert variant='destructive'>
          <AlertTitle>
            <Trans>Upload failed</Trans>
          </AlertTitle>
          <AlertDescription>{uploadError}</AlertDescription>
        </Alert>
      ) : null}

      <Separator />

      {/* Toolbar */}
      <div className='flex flex-wrap items-center gap-3'>
        {/* Search */}
        <div className='relative min-w-[200px] flex-1'>
          <Search className='text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
          <Input
            placeholder={t`Search attachments`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className='ps-9'
          />
          {searchQuery && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon'
                  className='absolute top-1/2 right-1 h-6 w-6 -translate-y-1/2'
                  onClick={() => setSearchQuery('')}
                  aria-label={t`Clear search`}
                >
                  <X className='h-3 w-3' />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t`Clear search`}</TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Filter */}
        <Select
          value={filterType}
          onValueChange={(v) => setFilterType(v as FilterType)}
        >
          <SelectTrigger className='w-[140px]'>
            <SelectValue placeholder={t`Filter`} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='all'>
              <Trans>All files</Trans>
            </SelectItem>
            <SelectItem value='images'>
              <Trans>Images</Trans>
            </SelectItem>
            <SelectItem value='documents'>
              <Trans>Documents</Trans>
            </SelectItem>
          </SelectContent>
        </Select>

        {/* Sort */}
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortBy)}>
          <SelectTrigger className='w-[130px]'>
            <ArrowUpDown className='me-2 h-4 w-4' />
            <SelectValue placeholder={t`Sort`} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='date'>
              <Trans>Date</Trans>
            </SelectItem>
            <SelectItem value='name'>
              <Trans>Name</Trans>
            </SelectItem>
            <SelectItem value='size'>
              <Trans>Size</Trans>
            </SelectItem>
          </SelectContent>
        </Select>

        {/* View toggle */}
        <div className='flex rounded-md border'>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={viewMode === 'grid' ? 'default' : 'ghost'}
                size='icon'
                className='rounded-e-none'
                onClick={() => setViewMode('grid')}
                aria-label={t`Grid view`}
              >
                <Grid3X3 className='h-4 w-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t`Grid view`}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                size='icon'
                className='rounded-s-none'
                onClick={() => setViewMode('list')}
                aria-label={t`List view`}
              >
                <List className='h-4 w-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t`List view`}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Drop zone / Content */}
      <div
        className={`min-h-[400px] rounded-lg border-2 border-dashed transition-colors ${
          isDragging ? 'border-primary bg-primary/5' : 'border-transparent'
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isLoading ? (
          <AttachmentsPageSkeleton viewMode={viewMode} />
        ) : error ? (
          <div className='px-4 py-8'>
            <GeneralError error={error} minimal mode='inline' reset={refetch} />
          </div>
        ) : filteredAttachments.length === 0 ? (
          <EmptyState
            icon={attachments.length === 0 ? Image : Search}
            title={
              attachments.length === 0
                ? t`No attachments yet`
                : t`No attachments match your search`
            }
            description={
              attachments.length > 0
                ? t`Try a different search term or filter.`
                : editable
                  ? t`Drag and drop files here, or click "Upload files" to get started.`
                  : undefined
            }
            className='h-[400px]'
          />
        ) : viewMode === 'grid' ? (
          <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'>
            {filteredAttachments.map((attachment) => (
              <AttachmentGridItem
                key={attachment.id}
                attachment={attachment}
                editable={editable}
                deletable={deletable}
                copiedId={copiedId}
                isDeleting={
                  deleteMutation.isPending &&
                  deleteMutation.variables === attachment.id
                }
                onCopy={handleCopy}
                onCaption={setCaptioning}
                onDelete={handleDelete}
                onOpen={handleOpen}
              />
            ))}
          </div>
        ) : (
          <div className='space-y-2'>
            {filteredAttachments.map((attachment) => (
              <AttachmentListItem
                key={attachment.id}
                attachment={attachment}
                editable={editable}
                deletable={deletable}
                copiedId={copiedId}
                isDeleting={
                  deleteMutation.isPending &&
                  deleteMutation.variables === attachment.id
                }
                onCopy={handleCopy}
                onCaption={setCaptioning}
                onDelete={handleDelete}
                onOpen={handleOpen}
              />
            ))}
          </div>
        )}
      </div>

      <ImageLightbox
        images={lightboxMedia}
        currentIndex={currentIndex}
        open={lightboxOpen}
        onOpenChange={(isOpen) => !isOpen && closeLightbox()}
        onIndexChange={setCurrentIndex}
      />

      {captioning && (
        <AttachmentCaptionDialog
          item={{
            name: captioning.name,
            caption: captioning.caption,
            previewUrl: attachmentAddress(baseURL, captioning.id, '/preview'),
            previewKind: 'image',
          }}
          onSave={(caption) => saveCaption(captioning, caption)}
          onClose={() => setCaptioning(null)}
        />
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
        title={t`Delete attachment`}
        desc={
          pendingDelete
            ? t`Delete "${pendingDelete.name}"? This cannot be undone.`
            : ''
        }
        confirmText={t`Delete`}
        icon={<Trash2 className='size-4' />}
        destructive
        isLoading={deleteMutation.isPending}
        handleConfirm={confirmDelete}
      />
    </div>
  )
}

interface AttachmentItemProps {
  attachment: Attachment
  // Whether the reader may caption the file, and delete it
  editable: boolean
  deletable: boolean
  copiedId: string | null
  isDeleting: boolean
  onCopy: (attachment: Attachment) => void
  onCaption: (attachment: Attachment) => void
  onDelete: (attachment: Attachment) => void
  onOpen: (attachment: Attachment) => void
}

function AttachmentGridItem({
  attachment,
  editable,
  deletable,
  copiedId,
  isDeleting,
  onCopy,
  onCaption,
  onDelete,
  onOpen,
}: AttachmentItemProps) {
  const { t } = useLingui()
  const { formatFileSize } = useFormat()
  const FileIcon = getFileIcon(attachment.type)
  const { baseURL } = useWikiBaseURL()
  const thumbnail = attachmentAddress(baseURL, attachment.id, '/thumbnail')

  return (
    <div className='group bg-card hover:bg-hover relative overflow-hidden rounded-lg border transition-colors'>
      {/* Preview - clickable to open lightbox (images) or save (files) */}
      <button
        type='button'
        onClick={() => onOpen(attachment)}
        className='bg-muted flex aspect-square w-full items-center justify-center overflow-hidden'
      >
        {isImage(attachment.type) ? (
          <AssetImage
            src={thumbnail}
            alt={attachment.caption || attachment.name}
            className='h-full w-full object-cover text-transparent'
          />
        ) : (
          <FileIcon className='text-muted-foreground h-12 w-12' />
        )}
      </button>

      {/* Info */}
      <div className='p-3'>
        <p className='truncate text-sm font-medium' title={attachment.name}>
          {attachment.name}
        </p>
        <p
          className='text-muted-foreground truncate text-xs'
          title={attachment.caption}
        >
          {attachment.caption || formatFileSize(attachment.size)}
        </p>
      </div>

      {/* Actions overlay - clicking background opens attachment, buttons stop propagation.
          A touch screen has no hover, so there the buttons always show, along the
          top and with no dimming, so the thumbnail and its name stay readable. */}
      <div
        className='absolute inset-0 flex cursor-pointer items-center justify-center gap-2 bg-black/50 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:items-start [@media(hover:none)]:bg-transparent [@media(hover:none)]:pt-2 [@media(hover:none)]:opacity-100'
        onClick={() => onOpen(attachment)}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='outline'
              size='icon'
              onClick={(e) => {
                e.stopPropagation()
                onCopy(attachment)
              }}
              aria-label={t`Copy embed link`}
            >
              {copiedId === attachment.id ? (
                <Check className='h-4 w-4' />
              ) : (
                <Copy className='h-4 w-4' />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t`Copy embed link`}</TooltipContent>
        </Tooltip>
        {editable && isImage(attachment.type) && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant='outline'
                size='icon'
                onClick={(e) => {
                  e.stopPropagation()
                  onCaption(attachment)
                }}
                aria-label={
                  attachment.caption ? t`Edit caption` : t`Add caption`
                }
              >
                <Captions className='h-4 w-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {attachment.caption ? t`Edit caption` : t`Add caption`}
            </TooltipContent>
          </Tooltip>
        )}
        {deletable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant='outline'
                size='icon'
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(attachment)
                }}
                loading={isDeleting}
                icon={<Trash2 className='h-4 w-4' />}
                aria-label={t`Delete attachment`}
              ></Button>
            </TooltipTrigger>
            <TooltipContent>{t`Delete attachment`}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

function AttachmentListItem({
  attachment,
  editable,
  deletable,
  copiedId,
  isDeleting,
  onCopy,
  onCaption,
  onDelete,
  onOpen,
}: AttachmentItemProps) {
  const { t } = useLingui()
  const { formatFileSize, formatTimestamp } = useFormat()
  const FileIcon = getFileIcon(attachment.type)
  const { baseURL } = useWikiBaseURL()
  const thumbnail = attachmentAddress(baseURL, attachment.id, '/thumbnail')

  return (
    <div className='hover:bg-hover flex items-center gap-4 rounded-lg border p-3 transition-colors'>
      {/* Icon/Preview - clickable */}
      <button
        type='button'
        onClick={() => onOpen(attachment)}
        className='bg-muted flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded'
      >
        {isImage(attachment.type) ? (
          <AssetImage
            src={thumbnail}
            alt={attachment.caption || ''}
            className='h-16 w-16 rounded object-cover text-transparent'
          />
        ) : (
          <FileIcon className='text-muted-foreground h-8 w-8' />
        )}
      </button>

      {/* Info */}
      <div className='min-w-0 flex-1'>
        <button
          type='button'
          onClick={() => onOpen(attachment)}
          className='truncate font-medium hover:underline'
        >
          {attachment.name}
        </button>
        {attachment.caption && (
          <p
            className='text-muted-foreground truncate text-sm'
            title={attachment.caption}
          >
            {attachment.caption}
          </p>
        )}
        <p className='text-muted-foreground text-sm'>
          {formatFileSize(attachment.size)} &middot;{' '}
          {formatTimestamp(attachment.created)}
        </p>
      </div>

      {/* Actions: an image or a video opens in the viewer; any other file
          is served to save, so its button says so. */}
      <div className='flex gap-1'>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='ghost'
              size='icon'
              onClick={() => onOpen(attachment)}
              aria-label={
                viewable(attachment) ? t`Open attachment` : t`Download`
              }
            >
              {viewable(attachment) ? (
                <ExternalLink className='h-4 w-4' />
              ) : (
                <Download className='h-4 w-4' />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {viewable(attachment) ? t`Open attachment` : t`Download`}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='ghost'
              size='icon'
              onClick={() => onCopy(attachment)}
              aria-label={t`Copy embed link`}
            >
              {copiedId === attachment.id ? (
                <Check className='h-4 w-4' />
              ) : (
                <Copy className='h-4 w-4' />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t`Copy embed link`}</TooltipContent>
        </Tooltip>
        {editable && isImage(attachment.type) && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant='ghost'
                size='icon'
                onClick={() => onCaption(attachment)}
                aria-label={
                  attachment.caption ? t`Edit caption` : t`Add caption`
                }
              >
                <Captions className='h-4 w-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {attachment.caption ? t`Edit caption` : t`Add caption`}
            </TooltipContent>
          </Tooltip>
        )}
        {deletable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant='ghost'
                size='icon'
                onClick={() => onDelete(attachment)}
                loading={isDeleting}
                icon={<Trash2 className='h-4 w-4' />}
                className='text-muted-foreground'
                aria-label={t`Delete attachment`}
              ></Button>
            </TooltipTrigger>
            <TooltipContent>{t`Delete attachment`}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

function AttachmentsPageSkeleton({ viewMode }: { viewMode: ViewMode }) {
  if (viewMode === 'grid') {
    return (
      <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'>
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <div key={i} className='overflow-hidden rounded-lg border'>
            <Skeleton className='aspect-square w-full' />
            <div className='space-y-2 p-3'>
              <Skeleton className='h-4 w-3/4' />
              <Skeleton className='h-3 w-1/2' />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className='space-y-2'>
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className='flex items-center gap-4 rounded-lg border p-3'>
          <Skeleton className='h-16 w-16 shrink-0 rounded' />
          <div className='flex-1 space-y-2'>
            <Skeleton className='h-5 w-48' />
            <Skeleton className='h-4 w-32' />
          </div>
        </div>
      ))}
    </div>
  )
}

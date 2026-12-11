// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { toast } from '@mochi/web'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AttachmentsPage } from './attachments-page'

const updateAttachment = vi.hoisted(() => vi.fn())
const uploadAttachment = vi.hoisted(() => vi.fn())

// What the wiki's info grants the reader; each test sets its own.
const granted = vi.hoisted(() => ({
  permissions: {
    view: true,
    edit: true,
    delete: true,
    manage: false,
    owner: false,
  },
}))

vi.mock('@/context/wiki-base-url-context', () => ({
  useWikiBaseURL: () => ({
    baseURL: '/wikis/w1/',
    permissions: granted.permissions,
  }),
  useWikiBaseURLOptional: () => ({
    baseURL: '/wikis/w1/',
    permissions: granted.permissions,
  }),
}))
vi.mock('@/hooks/use-wiki', () => ({
  useAttachments: () => ({
    data: {
      attachments: [
        {
          id: 'a1',
          name: 'photo.png',
          type: 'image/png',
          size: 10,
          created: 1,
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUploadAttachment: () => ({ mutate: uploadAttachment, isPending: false }),
  useUpdateAttachment: () => ({ mutateAsync: updateAttachment }),
  useDeleteAttachment: () => ({ mutate: vi.fn(), isPending: false }),
}))
// The caption dialog is lib/web's; here it saves a fixed caption.
vi.mock('@mochi/web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mochi/web')>()),
  AttachmentCaptionDialog: ({
    onSave,
  }: {
    onSave: (caption: string) => void
  }) => <button onClick={() => onSave('Sunset')}>Save caption</button>,
}))

function show() {
  return render(
    <I18nProvider i18n={i18n}>
      <AttachmentsPage />
    </I18nProvider>
  )
}

function caption() {
  fireEvent.click(screen.getByRole('button', { name: 'Add caption' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))
}

function grant(edit: boolean, remove: boolean) {
  granted.permissions = { ...granted.permissions, edit, delete: remove }
}

function drop() {
  const zone = document.querySelector('.border-dashed')!
  const file = new File(['x'], 'drop.png', { type: 'image/png' })
  fireEvent.dragOver(zone, { dataTransfer: { files: [file] } })
  fireEvent.drop(zone, { dataTransfer: { files: [file] } })
}

// The server refuses an upload or a caption without edit, and a delete
// without delete, so the page offers none of them to a reader who lacks it.
// Copying the embed link and opening the file stay.
describe('AttachmentsPage permissions', () => {
  beforeEach(() => {
    uploadAttachment.mockReset()
    grant(true, true)
  })

  it('offers a reader no upload, caption or delete', () => {
    grant(false, false)
    show()
    expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add caption' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Delete attachment' })
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Copy embed link' })
    ).toBeInTheDocument()
  })

  it('takes no file dropped by a reader', () => {
    grant(false, false)
    show()
    drop()
    expect(uploadAttachment).not.toHaveBeenCalled()
  })

  it('uploads a file dropped by an editor', () => {
    show()
    drop()
    expect(uploadAttachment).toHaveBeenCalledTimes(1)
  })

  it('offers an editor without delete upload and caption only', () => {
    grant(true, false)
    show()
    expect(
      screen.getByRole('button', { name: 'Upload files' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Add caption' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Delete attachment' })
    ).toBeNull()
  })

  it('offers delete with the delete permission', () => {
    show()
    expect(
      screen.getByRole('button', { name: 'Delete attachment' })
    ).toBeInTheDocument()
  })
})

// The caption shows on save and goes back if the server refuses. The error is
// taken from the request's own promise, so it still shows once the page that
// sent it has gone.
describe('AttachmentsPage caption', () => {
  beforeEach(() => {
    updateAttachment.mockReset()
    vi.restoreAllMocks()
    grant(true, true)
  })

  it('says so when the server refuses', async () => {
    const error = vi.spyOn(toast, 'error')
    updateAttachment.mockRejectedValue({ response: { status: 500 } })
    show()
    caption()
    expect(updateAttachment).toHaveBeenCalledWith({
      id: 'a1',
      caption: 'Sunset',
    })
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('Failed to save caption')
    )
  })

  it('still says so after the page has gone', async () => {
    const error = vi.spyOn(toast, 'error')
    let refuse!: (reason: unknown) => void
    updateAttachment.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject
      })
    )
    const view = show()
    caption()
    view.unmount()
    refuse({ response: { status: 500 } })
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('Failed to save caption')
    )
  })
})

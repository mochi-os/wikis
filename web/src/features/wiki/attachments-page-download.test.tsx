// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

// A file that is not an image is saved through the shell, which fetches it
// with the token in a header: opened in a tab, its address carried the asset
// token into the address bar and the history.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AttachmentsPage } from './attachments-page'

const shell = vi.hoisted(() => ({
  downloads: [] as Array<[string, string]>,
  opened: [] as string[],
}))

vi.mock('@/context/wiki-base-url-context', () => {
  const context = () => ({
    baseURL: '/wikis/w1/',
    permissions: {
      view: true,
      edit: false,
      delete: false,
      manage: false,
      owner: false,
    },
  })
  return { useWikiBaseURL: context, useWikiBaseURLOptional: context }
})
vi.mock('@/hooks/use-wiki', () => ({
  useAttachments: () => ({
    data: {
      attachments: [
        {
          id: 'a1',
          name: 'plan.pdf',
          type: 'application/pdf',
          size: 10,
          created: 1,
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUploadAttachment: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateAttachment: () => ({ mutateAsync: vi.fn() }),
  useDeleteAttachment: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  authenticatedUrl: (url: string) => `${url}?token=asset-token`,
  shellDownload: async (url: string, name: string) => {
    shell.downloads.push([url, name])
    return true
  },
}))

describe('opening a file on the attachments page', () => {
  it('saves it through the shell rather than opening its address', () => {
    vi.spyOn(window, 'open').mockImplementation((url) => {
      shell.opened.push(String(url))
      return null
    })
    const view = render(
      <I18nProvider i18n={i18n}>
        <AttachmentsPage />
      </I18nProvider>
    )
    expect(screen.getByText('plan.pdf')).toBeInTheDocument()
    // The grid tile's preview, which opens the file.
    fireEvent.click(view.container.querySelector('button.aspect-square')!)
    expect(shell.opened).toEqual([])
    expect(shell.downloads).toEqual([
      ['/wikis/w1/attachments/a1?token=asset-token', 'plan.pdf'],
    ])
  })

  // THE POINT (#2183): the list row's button for a file that is saved says
  // Download, not Open.
  it('labels the button of a file it saves Download', () => {
    render(
      <I18nProvider i18n={i18n}>
        <AttachmentsPage />
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'List view' }))
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open attachment' })).toBeNull()
  })
})

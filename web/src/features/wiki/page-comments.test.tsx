// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PageComments } from './page-comments'

const state = vi.hoisted(() => ({
  data: undefined as { comments: [] } | undefined,
  error: null as Error | null,
}))

vi.mock('@/hooks/use-wiki', () => {
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    progress: null,
  })
  return {
    usePageComments: () => ({ ...state, isLoading: false, refetch: vi.fn() }),
    useCreateComment: mutation,
    useEditComment: mutation,
    useDeleteComment: mutation,
  }
})

function setup() {
  const client = new QueryClient()
  const comments = () => (
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <PageComments slug='home' isOwner={false} canComment />
      </I18nProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(comments())
  return () => rerender(comments())
}

describe('PageComments after a failed load', () => {
  beforeEach(() => {
    state.data = { comments: [] }
    state.error = null
  })

  // The form holds the text, so anything shown in its place threw it away.
  it('keeps a comment being typed when a refresh fails', () => {
    const redraw = setup()
    if (!screen.queryByRole('textbox')) {
      fireEvent.click(screen.getAllByRole('button')[0])
    }
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Half a comment' },
    })
    state.error = new Error('boom')
    redraw()
    expect(screen.getByRole('textbox')).toHaveValue('Half a comment')
  })

  it('says a first load failed rather than that there are no comments', () => {
    state.data = undefined
    state.error = new Error('boom')
    setup()
    expect(
      screen.getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument()
    expect(screen.queryByText('No comments yet')).toBeNull()
  })
})

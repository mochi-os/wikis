// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RevertPage } from './revert-page'

const revert = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}))
vi.mock('@/hooks/use-wiki', () => ({
  useRevertPage: () => ({ mutate: revert, isPending: false }),
}))

function show() {
  render(
    <I18nProvider i18n={i18n}>
      <RevertPage slug='home' version={3} wikiId='w1' />
    </I18nProvider>
  )
}

// With no comment the server stores its own note, which each reader sees in
// their own language. A sentence put in the field reached every reader and
// replica in the reverter's.
describe('Revert page comment', () => {
  beforeEach(() => revert.mockReset())

  it('starts empty and is sent empty when nothing is typed', () => {
    show()
    expect(screen.getByLabelText('Revert comment')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Revert' }))
    expect(revert.mock.lastCall?.[0]).toEqual({
      slug: 'home',
      version: 3,
      comment: '',
    })
  })

  it('sends what the reverter typed', () => {
    show()
    fireEvent.change(screen.getByLabelText('Revert comment'), {
      target: { value: '  Spam removed ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Revert' }))
    expect(revert.mock.lastCall?.[0]).toMatchObject({
      comment: 'Spam removed',
    })
  })
})

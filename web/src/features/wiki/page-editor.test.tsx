// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Attachment, WikiPage } from '@/types/wiki'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { toast } from '@mochi/web'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PageEditor } from './page-editor'

type Block = (locations: {
  current: { pathname: string }
  next: { pathname: string }
}) => boolean

const away = {
  current: { pathname: '/w1/home/edit' },
  next: { pathname: '/w1/home' },
}

// The router's blocker as the editor registers it, and whether each
// navigation the editor makes would have been held at the moment it was made.
const state = vi.hoisted(() => ({
  block: null as Block | null,
  blocked: false,
  proceed: vi.fn(),
  reset: vi.fn(),
  navigate: vi.fn(),
  held: [] as boolean[],
  edit: vi.fn(),
  create: vi.fn(),
  invalidate: vi.fn(),
  attachments: [] as Attachment[],
  permissions: {
    view: true,
    edit: true,
    delete: true,
    manage: false,
    owner: false,
  },
}))

vi.mock('@/context/wiki-base-url-context', () => ({
  useWikiBaseURLOptional: () => ({
    baseURL: '/wikis/w1/-/',
    wiki: { id: 'w1', fingerprint: 'f1', name: 'Docs', home: 'home' },
    permissions: state.permissions,
  }),
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => (options: unknown) => {
    state.held.push(state.block!(away))
    state.navigate(options)
  },
  useBlocker: (options: { shouldBlockFn: Block }) => {
    state.block = options.shouldBlockFn
    return state.blocked
      ? { status: 'blocked', proceed: state.proceed, reset: state.reset }
      : { status: 'idle' }
  },
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useRouter: () => ({
    buildLocation: () => ({ publicHref: '/w1/home' }),
    history: { createHref: (href: string) => '/wikis' + href },
  }),
}))

vi.mock('@/hooks/use-wiki', () => ({
  useInvalidatePages: () => state.invalidate,
  useEditPage: () => ({ mutate: state.edit, isPending: false }),
  useCreatePage: () => ({ mutate: state.create, isPending: false }),
  useAttachments: () => ({
    data: { attachments: state.attachments },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUploadAttachment: () => ({
    mutate: vi.fn(),
    isPending: false,
    progress: null,
  }),
  useDeleteAttachment: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('./markdown-content', () => ({ MarkdownContent: () => null }))

const page: WikiPage = {
  id: 'p1',
  slug: 'home',
  title: 'Home',
  content: 'Welcome.',
  author: 'a1',
  created: 0,
  updated: 0,
  version: 1,
  tags: [],
}

function show(isNew = false) {
  render(
    <I18nProvider i18n={i18n}>
      {isNew ? (
        <PageEditor slug='' isNew wikiId='w1' />
      ) : (
        <PageEditor page={page} slug='home' wikiId='w1' />
      )}
    </I18nProvider>
  )
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

// Runs the success callback the editor gave its mutation, as the request
// answering would.
function answer(mutate: ReturnType<typeof vi.fn>, result: unknown) {
  const options = mutate.mock.lastCall?.[1] as {
    onSuccess: (result: unknown) => void
  }
  options.onSuccess(result)
}

beforeEach(() => {
  state.block = null
  state.blocked = false
  state.proceed.mockReset()
  state.reset.mockReset()
  state.navigate.mockReset()
  state.held = []
  state.edit.mockReset()
  state.create.mockReset()
  state.invalidate.mockReset()
  state.attachments = []
  state.permissions = { ...state.permissions, edit: true, delete: true }
})

// The route's slug is a redirect's source when the page was reached through
// one; the page itself has its own. A save under the source made a second
// page there that the redirect then hid.
describe('Page editor slug', () => {
  function showAt(slug: string) {
    render(
      <I18nProvider i18n={i18n}>
        <PageEditor page={page} slug={slug} wikiId='w1' />
      </I18nProvider>
    )
  }

  it('saves a page reached through a redirect under its own slug', () => {
    showAt('old')
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(state.edit.mock.lastCall?.[0]).toMatchObject({ slug: 'home' })
  })

  it('goes to the page the server saved', () => {
    showAt('old')
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    answer(state.edit, { id: 'p1', slug: 'home', version: 2, created: false })
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$wikiId/$page',
      params: { wikiId: 'w1', page: 'home' },
    })
  })

  it('cancels back to the page, not the redirect', () => {
    showAt('old')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$wikiId/$page',
      params: { wikiId: 'w1', page: 'home' },
    })
  })
})

// A route that passes no wiki is one whose base already names it (a domain
// route, a direct entity address): the editor stays in the $page tree there,
// whatever wiki its context carries, as the $wikiId tree refuses to match.
describe('Page editor without a wiki from its route', () => {
  function showBare(isNew = false) {
    render(
      <I18nProvider i18n={i18n}>
        {isNew ? (
          <PageEditor slug='' isNew />
        ) : (
          <PageEditor page={page} slug='home' />
        )}
      </I18nProvider>
    )
  }

  it('goes to the saved page by its slug alone', () => {
    showBare()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    answer(state.edit, { id: 'p1', slug: 'home', version: 2, created: false })
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$page',
      params: { page: 'home' },
    })
  })

  it('goes to a created page by its slug alone', () => {
    showBare(true)
    type('Title', 'Recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Create page' }))
    answer(state.create, { slug: 'recipes' })
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$page',
      params: { page: 'recipes' },
    })
  })

  it('cancels to the page by its slug alone', () => {
    showBare()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/$page',
      params: { page: 'home' },
    })
  })
})

// A save names the version its draft was made from, and one the page has
// moved on from is refused: the editor then reads the page again, keeps the
// draft, and offers to review what changed before saving again.
describe('Page editor base version', () => {
  it('sends the version the draft was made from', () => {
    show()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(state.edit.mock.lastCall?.[0]).toMatchObject({ version: 1 })
  })

  it('keeps the draft and reads the page again when the save is refused', () => {
    show()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const options = state.edit.mock.lastCall?.[1] as {
      onError: (error: unknown) => void
    }
    options.onError({ status: 409 })
    expect(state.invalidate).toHaveBeenCalledTimes(1)
    expect(state.navigate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Content')).toHaveValue('Welcome back.')
  })

  // The page given follows every read while the editor is open (a frame from
  // the wiki, an invalidation, the window's focus). Another person's edit
  // read so must not become the save's base, or the save replaces it with no
  // refusal.
  const moved: WikiPage = {
    ...page,
    content: 'Changed elsewhere.',
    version: 2,
  }

  function showThenRead(next: WikiPage) {
    const view = render(
      <I18nProvider i18n={i18n}>
        <PageEditor page={page} slug='home' wikiId='w1' />
      </I18nProvider>
    )
    return () =>
      view.rerender(
        <I18nProvider i18n={i18n}>
          <PageEditor page={next} slug='home' wikiId='w1' />
        </I18nProvider>
      )
  }

  function save() {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  }

  function refuse() {
    const options = state.edit.mock.lastCall?.[1] as {
      onError: (error: unknown) => void
    }
    act(() => options.onError({ status: 409 }))
  }

  it('names the version it was made from after the page is read again', () => {
    const read = showThenRead(moved)
    type('Content', 'Welcome back.')
    read()
    save()
    expect(state.edit.mock.lastCall?.[0]).toMatchObject({
      version: 1,
      original: { title: 'Home', content: 'Welcome.' },
    })
  })

  it('says the page changed under the draft and offers to review it', () => {
    const read = showThenRead(moved)
    expect(screen.queryByRole('status')).toBeNull()
    read()
    expect(screen.getByRole('status')).toHaveTextContent(
      'This page changed somewhere else.'
    )
    expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument()
    expect(screen.getByLabelText('Content')).toHaveValue('Welcome.')
  })

  it('takes the page read again as its base once a save is refused', () => {
    const read = showThenRead(moved)
    type('Content', 'Welcome back.')
    read()
    save()
    refuse()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText('Content')).toHaveValue('Welcome back.')
    save()
    expect(state.edit.mock.lastCall?.[0]).toMatchObject({
      version: 2,
      original: { title: 'Home', content: 'Changed elsewhere.' },
    })
  })

  it('takes the page as the refusal reads it when the read comes after', () => {
    const read = showThenRead(moved)
    type('Content', 'Welcome back.')
    save()
    refuse()
    read()
    save()
    expect(state.edit.mock.lastCall?.[0]).toMatchObject({ version: 2 })
  })

  // "Review" with no context took the product-review sense in the
  // catalogues (de Bewertung, fr Avis); the refusal's action is looking over
  // what changed.
  it('offers review on the refusal, in the sense of looking over changes', () => {
    const catalogue = readFileSync(
      resolve(__dirname, '../../locales/de/messages.po'),
      'utf8'
    )
    const value = catalogue.match(
      /msgctxt "look over changes"\nmsgid "Review"\nmsgstr "(.*)"/
    )?.[1]
    expect(value).toBeTruthy()
    expect(value).not.toBe('Bewertung')
    // The id Lingui gives a message: its source and context, hashed.
    const id = createHash('sha256')
      .update('Review\u001flook over changes')
      .digest('base64')
      .slice(0, 6)
    const previous = i18n.locale
    i18n.load('de', { [id]: value! })
    i18n.activate('de')
    const shown = vi.spyOn(toast, 'error')
    try {
      show()
      type('Content', 'Welcome back.')
      save()
      refuse()
      const options = shown.mock.lastCall?.[1] as {
        action: { label: string }
      }
      expect(options.action.label).toBe(value)
    } finally {
      shown.mockRestore()
      i18n.activate(previous)
    }
  })
})

// A page URL derived from a title in any script, as the server takes it.
describe('Page editor page URL', () => {
  it.each([
    ['Café menu', 'café-menu'],
    ['Новости дня', 'новости-дня'],
    ['日本語 ページ', '日本語-ページ'],
    ['हिंदी पृष्ठ', 'हिंदी-पृष्ठ'],
    ['  A.b/c  ', 'a-b-c'],
  ])('derives %s as %s', (title, slug) => {
    show(true)
    type('Title', title)
    expect(screen.getByLabelText('Page URL')).toHaveValue(slug)
  })
})

// The insert dialog's delete is refused by the server without the wiki's
// delete permission, which editing does not imply.
describe('Page editor attachment delete', () => {
  const photo: Attachment = {
    id: 'a1',
    name: 'photo.png',
    type: 'image/png',
    size: 10,
    created: 1,
  }

  function openInsert() {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
  }

  it('is offered with the delete permission', () => {
    state.attachments = [photo]
    openInsert()
    expect(
      screen.getByRole('button', { name: 'Delete attachment' })
    ).toBeInTheDocument()
  })

  it('is not offered without it', () => {
    state.attachments = [photo]
    state.permissions = { ...state.permissions, delete: false }
    openInsert()
    expect(screen.getByText('photo.png')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Delete attachment' })
    ).toBeNull()
  })
})

describe('Page editor leaving', () => {
  it('lets a link away through while nothing is edited', () => {
    show()
    expect(state.block!(away)).toBe(false)
  })

  it('holds a link away while an edit is unsaved', () => {
    show()
    type('Content', 'Welcome back.')
    expect(state.block!(away)).toBe(true)
    type('Content', 'Welcome.')
    expect(state.block!(away)).toBe(false)
    type('Title', 'Start')
    expect(state.block!(away)).toBe(true)
  })

  it('does not hold a new page with nothing typed', () => {
    show(true)
    expect(state.block!(away)).toBe(false)
  })

  it('holds a new page once a title or content is typed', () => {
    show(true)
    type('Title', 'Recipes')
    expect(state.block!(away)).toBe(true)
    type('Title', '')
    type('Content', 'Soup.')
    expect(state.block!(away)).toBe(true)
  })

  it('asks before Cancel drops an edit', () => {
    show()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(state.held).toEqual([true])
  })

  it('leaves without asking after a save', () => {
    show()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    answer(state.edit, { page })
    expect(state.navigate).toHaveBeenCalledTimes(1)
    expect(state.held).toEqual([false])
  })

  it('leaves without asking after a new page is created', () => {
    show(true)
    type('Title', 'Recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Create page' }))
    answer(state.create, { slug: 'recipes' })
    expect(state.navigate).toHaveBeenCalledTimes(1)
    expect(state.held).toEqual([false])
  })

  it('leaves once the edit is discarded', () => {
    state.blocked = true
    show()
    expect(screen.getByText('Discard changes?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(state.proceed).toHaveBeenCalledTimes(1)
  })

  it('stays when the question is dismissed', () => {
    state.blocked = true
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(state.reset).toHaveBeenCalledTimes(1)
    expect(state.proceed).not.toHaveBeenCalled()
  })
})

// A page is shared from its menu once it is there; the editor names no
// accounts on other networks for a save to post to.
describe('Page editor accounts', () => {
  it('sends none for a new page', () => {
    show(true)
    expect(screen.queryByText('Also post to')).toBeNull()
    type('Title', 'Recipes')
    fireEvent.click(screen.getByRole('button', { name: 'Create page' }))
    expect(state.create).toHaveBeenCalledTimes(1)
    expect(state.create.mock.lastCall?.[0]).not.toHaveProperty('accounts')
  })

  it('sends none when a page is saved', () => {
    show()
    type('Content', 'Welcome back.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(state.edit).toHaveBeenCalledTimes(1)
    expect(state.edit.mock.lastCall?.[0]).not.toHaveProperty('accounts')
  })
})

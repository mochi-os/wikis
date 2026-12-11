// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { describe, expect, it, vi } from 'vitest'
import { attachmentAddress, attachmentMarkdown } from './attachment-url'

// In the shell's frame authenticatedUrl adds the asset token as a query.
vi.mock('@mochi/web', async () => ({
  ...(await import('@mochi/web/lib/request-path.ts')),
  isImage: (await import('@mochi/web/lib/attachment-utils.ts')).isImage,
  authenticatedUrl: (url: string) => `${url}?token=asset`,
}))

// The snippet the editor inserts and the attachments page copies. A bracket
// in a name ended the link text early, so the page showed neither the image
// nor its name; a backslash escaped whatever followed it.
describe('attachmentMarkdown', () => {
  it('escapes brackets and backslashes in an image name', () => {
    expect(
      attachmentMarkdown({ id: 'a1', name: 'plan [v2].png', type: 'image/png' })
    ).toBe('![plan \\[v2\\].png](attachments/a1/thumbnail)')
    expect(
      attachmentMarkdown({ id: 'a1', name: 'c:\\x].png', type: 'image/png' })
    ).toBe('![c:\\\\x\\].png](attachments/a1/thumbnail)')
  })

  it('escapes them in a file name', () => {
    expect(
      attachmentMarkdown({
        id: 'a 2',
        name: '[draft] notes.pdf',
        type: 'application/pdf',
      })
    ).toBe('[\\[draft\\] notes.pdf](attachments/a%202)')
  })

  it('leaves a plain name as it is', () => {
    expect(
      attachmentMarkdown({ id: 'a1', name: 'photo.png', type: 'image/png' })
    ).toBe('![photo.png](attachments/a1/thumbnail)')
  })
})

describe('attachmentAddress', () => {
  it('puts a variant on the path, before the token', () => {
    expect(attachmentAddress('/wikis/w/-/', 'a b', '/thumbnail')).toBe(
      '/wikis/w/-/attachments/a%20b/thumbnail?token=asset'
    )
  })

  it('names the attachment itself with no variant', () => {
    expect(attachmentAddress('/wikis/w/-/', 'x')).toBe(
      '/wikis/w/-/attachments/x?token=asset'
    )
  })

  // A peer's id that is not one segment would aim the image at another
  // action. Core keeps an encoded slash inside its segment, so only the dot
  // segments and the empty id have no address.
  it('has no address for an id that is not one segment', () => {
    for (const id of ['.', '..', '']) {
      expect(attachmentAddress('/wikis/w/-/', id)).toBeUndefined()
    }
  })

  it('keeps a slash or a climb in an id inside its segment', () => {
    expect(attachmentAddress('/wikis/w/-/', '../delete')).toBe(
      '/wikis/w/-/attachments/..%2Fdelete?token=asset'
    )
    expect(attachmentAddress('/wikis/w/-/', 'a/thumbnail')).toBe(
      '/wikis/w/-/attachments/a%2Fthumbnail?token=asset'
    )
  })

  it('keeps a query in an id inside its segment', () => {
    expect(attachmentAddress('/wikis/w/-/', 'x?y=1')).toBe(
      '/wikis/w/-/attachments/x%3Fy%3D1?token=asset'
    )
  })
})

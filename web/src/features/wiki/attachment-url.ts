// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { Attachment } from '@/types/wiki'
import { authenticatedUrl, isImage, path, tryPath } from '@mochi/web'

/**
 * An attachment's name as markdown link text. A `[` or `]` in it ends the
 * text early, or keeps the link from being read as one at all, and a `\`
 * escapes whatever follows it, so each is escaped.
 */
function attachmentLabel(name: string): string {
  return name.replace(/[\\[\]]/g, '\\$&')
}

/**
 * The markdown a page embeds an attachment with: an image's thumbnail, or a
 * link to any other file. The address is relative, as page content keeps it.
 */
export function attachmentMarkdown(
  attachment: Pick<Attachment, 'id' | 'name' | 'type'>
): string {
  const url = `attachments/${encodeURIComponent(attachment.id)}`
  const label = attachmentLabel(attachment.name)
  return isImage(attachment.type)
    ? `![${label}](${url}/thumbnail)`
    : `[${label}](${url})`
}

/**
 * A wiki attachment's address, or one of its variants ('/thumbnail'). The
 * variant goes on before the token authenticatedUrl adds in the shell's
 * frame: appended after it, the variant's path ended up inside the token's
 * value, so the page asked for the full image with a token that could not
 * verify. The id can be a peer's, so it goes in through path; one that is not
 * a single segment has no address, and the caller leaves the image out.
 */
export function attachmentAddress(
  baseURL: string,
  id: string,
  variant: '' | '/thumbnail' | '/preview' = ''
): string | undefined {
  const attachment = tryPath(() => path`attachments/${id}`)
  if (attachment === undefined) return undefined
  return authenticatedUrl(`${baseURL}${attachment}${variant}`)
}

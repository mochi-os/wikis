// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState } from 'react'

/**
 * A list read a page at a time, as the history and changes views show it.
 * Each Load more asks for the next page, and the pages already shown stay
 * shown while it loads and when it fails, with the total they were read
 * under, so the view can say the page failed beside them and ask again.
 *
 * `offset` is the page to ask for; `shown` takes that page's answer and gives
 * every row read so far, the total, and `more` to ask for the next page.
 */
export function useLoadMore<T extends { id: string }>(limit: number) {
  const [offset, setOffset] = useState(0)
  const [earlier, setEarlier] = useState<{ items: T[]; total?: number }>({
    items: [],
  })

  const shown = (current: T[] | undefined, answered: number | undefined) => {
    const page = current ?? []
    let items = page
    if (offset > 0) {
      const seen = new Set(earlier.items.map((item) => item.id))
      items = [...earlier.items, ...page.filter((item) => !seen.has(item.id))]
    }
    const total = answered ?? earlier.total
    const more = () => {
      setEarlier({ items, total })
      setOffset(offset + limit)
    }
    return { items, total, more }
  }

  return { offset, shown }
}

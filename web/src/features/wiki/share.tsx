// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
//
// Share, for a page and for a whole wiki: a post of it in one of the user's
// feeds, a message of it in one of their chats, or its link copied. A page is
// shared by anyone signed in who can read it, as its title and its address,
// which opens the rest; a wiki by its managers, whose link is the mochi://
// one another server joins it by.
import {
  getAppBasepath,
  isDomainEntityRouting,
  path,
  tryPath,
  useAuthStore,
  type ShareProps,
} from '@mochi/web'
import endpoints from '@/api/endpoints'
import { classPath, wikisRequest } from '@/api/request'

/** What a Share entry of the page menu shares, without the words of its entries. */
export type ShareTarget = Omit<ShareProps, 'labels'>

// The wiki's page here: the route's own root on a domain routed to the wiki,
// else the wiki under the app's path.
function wikiPath(wiki: string): string {
  return isDomainEntityRouting()
    ? getAppBasepath()
    : classPath() + '/' + path`${wiki}`
}

function wikiAddress(wiki: string): string {
  return new URL(wikiPath(wiki), window.location.href).href
}

/** A page's address here, or undefined for a slug no address can hold. */
export function pageAddress(wiki: string, slug: string): string | undefined {
  const segment = tryPath(() => path`${slug}`)
  if (!segment) return undefined
  const base = wikiPath(wiki).replace(/\/+$/, '')
  return new URL(`${base}/${segment}`, window.location.href).href
}

/**
 * Share for one page, for a signed-in reader: undefined for an anonymous one,
 * who has no feed or chat to share it to. It says the page's title, and its
 * address opens the rest.
 */
export function usePageShare(
  page: { title: string; slug: string } | undefined,
  wiki: string | undefined
): ShareTarget | undefined {
  const authenticated = useAuthStore((state) => state.isAuthenticated)
  if (!authenticated || !page || !wiki) return undefined
  return {
    share: () => ({ text: page.title, url: pageAddress(wiki, page.slug) }),
  }
}

/**
 * Share for a whole wiki: its name and address, and its mochi:// link, which
 * conveys location only (a private wiki still needs view grants).
 */
export function useWikiShare(
  wiki: string | undefined,
  name: string
): ShareTarget | undefined {
  if (!wiki) return undefined
  return {
    share: () => ({ text: name, url: wikiAddress(wiki) }),
    link: async () => {
      const response = await wikisRequest.post<{
        data?: { link: string }
        link?: string
      }>(endpoints.wiki.share(wiki), {})
      return response.data?.link ?? response.link ?? ''
    },
  }
}

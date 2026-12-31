// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback } from 'react'
import { createFileRoute, Outlet, useRouter } from '@tanstack/react-router'
import type { WikiPermissions, WikiInfo, InfoResponse } from '@/types/wiki'
import { t } from '@lingui/core/macro'
import {
  requestHelpers,
  GeneralError,
  getApiBasepath,
  getErrorMessage,
  getEntityFingerprint,
  FullscreenRouteError,
} from '@mochi/web'
import { wikiRouted } from '@/lib/wiki-base-url'
import { WikiBaseURLProvider } from '@/context/wiki-base-url-context'
import { scoped, wikiInfoKey } from '@/hooks/use-wiki'

interface WikiRouteData {
  baseURL: string
  wiki: WikiInfo
  permissions: WikiPermissions
  infoError?: string
}

// Layout for the top-level $page tree: the wiki is named by the URL context
// (domain route or direct entity routing) rather than a path segment. Mirrors
// $wikiId/route.tsx. Each tree matches only in its own context (wikiRouted):
// on the app's own path the address /<wiki>/<page> would otherwise meet
// /$page/<screen> wherever the page's name is a screen's (history, edit,
// comments, ...), and the router prefers the static segment.
export const Route = createFileRoute('/_authenticated/$page')({
  params: { parse: (params) => (wikiRouted() ? params : false) },
  loader: async ({ context }): Promise<WikiRouteData> => {
    // getApiBasepath resolves the entity endpoint prefix for whichever
    // context mounted us: "/-/" on a whole-domain route, "/<route>/-/" on a
    // subpath route, "/<fingerprint>/-/" on direct entity routing.
    const baseURL = getApiBasepath()
    const fingerprint = getEntityFingerprint() ?? ''

    let info: InfoResponse | null = null
    let infoError: string | undefined
    try {
      info = await requestHelpers.get<InfoResponse>(
        scoped(baseURL, 'information')
      )
      // Seed the query cache so the provider that mounts under this route
      // reads the answer instead of asking for it a second time.
      context.queryClient.setQueryData(wikiInfoKey(), info)
    } catch (error) {
      // Keep wiki routes usable when info is temporarily unavailable.
      infoError = getErrorMessage(error, t`Failed to load wiki info`)
    }

    if (!info?.wiki) {
      return {
        baseURL,
        wiki: { id: fingerprint, name: fingerprint, home: 'home', fingerprint },
        permissions: {
          view: false,
          edit: false,
          delete: false,
          manage: false,
          owner: false,
        },
        infoError: infoError ?? t`Wiki not found`,
      }
    }

    return {
      baseURL,
      wiki: info.wiki,
      permissions: info.permissions ?? {
        view: false,
        edit: false,
        delete: false,
        manage: false,
        owner: false,
      },
      ...(infoError ? { infoError } : {}),
    }
  },
  component: WikiPageLayout,
  errorComponent: FullscreenRouteError,
})

function WikiPageLayout() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const retryLoadInfo = useCallback(() => {
    void router.invalidate()
  }, [router])

  return (
    <WikiBaseURLProvider
      baseURL={data.baseURL}
      wiki={data.wiki}
      permissions={data.permissions}
    >
      {data.infoError ? (
        <GeneralError
          error={data.infoError}
          minimal
          mode='inline'
          reset={retryLoadInfo}
          className='px-4 pt-4'
        />
      ) : null}
      <Outlet />
    </WikiBaseURLProvider>
  )
}

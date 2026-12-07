// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createContext, useContext, type ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'
import type { WikiPermissions } from '@/types/wiki'
import { getEntityIdFromPath, isEntityContext } from '@/api/request'
import { useWikiInfo, type WikiInfoResponse } from '@/hooks/use-wiki'

interface WikiContextValue {
  info: WikiInfoResponse | undefined
  permissions: WikiPermissions
  isLoading: boolean
  error: unknown
  refetch: () => void
}

const defaultPermissions: WikiPermissions = {
  view: false,
  edit: false,
  delete: false,
  manage: false,
  owner: false,
}

const WikiContext = createContext<WikiContextValue | null>(null)

export function WikiProvider({ children }: { children: ReactNode }) {
  // In class context, fetch the wiki-scoped info for the wiki named in the
  // URL so permissions (and the current wiki) reach the shell UI; the
  // class-wide info has neither. Entity context resolves wiki-scoped as-is.
  const location = useLocation()
  const urlWikiId = isEntityContext()
    ? undefined
    : (getEntityIdFromPath(location.pathname) ?? undefined)
  const { data, isLoading, error, refetch } = useWikiInfo(urlWikiId)

  const permissions = data?.permissions ?? defaultPermissions

  return (
    <WikiContext.Provider
      value={{ info: data, permissions, isLoading, error, refetch }}
    >
      {children}
    </WikiContext.Provider>
  )
}

export function useWikiContext() {
  const context = useContext(WikiContext)
  if (!context) {
    throw new Error('useWikiContext must be used within WikiProvider')
  }
  return context
}

export function usePermissions(): WikiPermissions {
  const context = useContext(WikiContext)
  return context?.permissions ?? defaultPermissions
}

const noMoves: Record<string, string> = {}

// The wiki's pages a schema step moved off a reserved name, old name to new,
// which a page's links to the old name are sent on to.
export function useWikiMoves(): Record<string, string> {
  const context = useContext(WikiContext)
  return context?.info?.wiki?.moves ?? noMoves
}

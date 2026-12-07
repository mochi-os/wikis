// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, redirect } from '@tanstack/react-router'
import { isEntityContext } from '@/api/request'
import { tagsQuery } from '@/hooks/use-wiki'
import { TagsScreen } from '@/features/wiki/wiki-screens'

export const Route = createFileRoute('/_authenticated/tags')({
  // This route serves entity routing only ({entity}/tags): its fetch resolves
  // against the entity in the URL. At the app's class path there is no entity
  // and no class-level tags action, so send stray loads to the wikis list.
  beforeLoad: () => {
    if (!isEntityContext()) throw redirect({ to: '/' })
  },
  // The address names what the view shows, so it is asked for beside the
  // route's code rather than once the view has mounted. Not awaited: the
  // view's query joins it. No wiki route holds this view, so its queries are
  // scoped as the view's are, to the app's own base.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(tagsQuery(''))
  },
  component: TagsRoute,
})

function TagsRoute() {
  return <TagsScreen />
}

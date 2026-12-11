// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, redirect } from '@tanstack/react-router'
import { isEntityContext } from '@/api/request'
import { tagPagesQuery } from '@/hooks/use-wiki'
import { TagScreen } from '@/features/wiki/wiki-screens'

export const Route = createFileRoute('/_authenticated/tag/$tag')({
  // This route serves entity routing only ({entity}/tag/{tag}): its fetch
  // resolves against the entity in the URL. At the app's class path there is
  // no entity and no class-level tag action, so send stray loads to the list.
  beforeLoad: () => {
    if (!isEntityContext()) throw redirect({ to: '/' })
  },
  // The address names what the view shows, so it is asked for beside the
  // route's code rather than once the view has mounted. Not awaited: the
  // view's query joins it. No wiki route holds this view, so its queries are
  // scoped as the view's are, to the app's own base.
  loader: ({ params, context }) => {
    void context.queryClient.prefetchQuery(tagPagesQuery('', params.tag))
  },
  component: TagPagesRoute,
})

function TagPagesRoute() {
  const { tag } = Route.useParams()
  return <TagScreen tag={tag} />
}

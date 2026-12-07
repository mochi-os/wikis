// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute } from '@tanstack/react-router'
import { getApiBasepath } from '@mochi/web'
import { attachmentsQuery } from '@/hooks/use-wiki'
import { AttachmentsScreen } from '@/features/wiki/page-screens'

export const Route = createFileRoute('/_authenticated/$page/attachments')({
  // As the wiki route's view: asked for beside the info.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(attachmentsQuery(getApiBasepath()))
  },
  component: AttachmentsRoute,
})

function AttachmentsRoute() {
  const { page } = Route.useParams()
  return <AttachmentsScreen slug={page ?? ''} />
}

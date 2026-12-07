// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { z } from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { RevertScreen } from '@/features/wiki/page-screens'

const searchSchema = z.object({
  version: z.coerce.number(),
})

export const Route = createFileRoute('/_authenticated/$wikiId/$page/revert')({
  validateSearch: searchSchema,
  component: RevertPageRoute,
})

function RevertPageRoute() {
  const { wikiId, page } = Route.useParams()
  const { version } = Route.useSearch()
  return <RevertScreen slug={page} version={version} wikiId={wikiId} />
}

// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { z } from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { NewScreen } from '@/features/wiki/wiki-screens'

const searchSchema = z.object({
  slug: z.string().optional(),
})

export const Route = createFileRoute('/_authenticated/$wikiId/new')({
  validateSearch: searchSchema,
  component: NewPageRoute,
})

function NewPageRoute() {
  const { wikiId } = Route.useParams()
  const { slug } = Route.useSearch()
  return <NewScreen wikiId={wikiId} slug={slug} />
}

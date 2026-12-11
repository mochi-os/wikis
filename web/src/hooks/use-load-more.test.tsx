// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useLoadMore } from './use-load-more'

type Row = { id: string }

const page = (from: number, count: number): Row[] =>
  Array.from({ length: count }, (_, i) => ({ id: `r${from + i}` }))

// A view's query is keyed on the offset, so a page that has not answered, or
// failed, has no data: the earlier pages and the total must come from what
// was shown before Load more.
describe('useLoadMore', () => {
  it('asks for the next page and keeps the earlier one with it', () => {
    const { result } = renderHook(() => useLoadMore<Row>(2))
    const first = result.current.shown(page(1, 2), 5)
    expect(result.current.offset).toBe(0)
    act(() => first.more())
    expect(result.current.offset).toBe(2)
    const both = result.current.shown(page(3, 2), 5)
    expect(both.items.map((row) => row.id)).toEqual(['r1', 'r2', 'r3', 'r4'])
    expect(both.total).toBe(5)
  })

  it('keeps the rows shown and the total while a later page fails', () => {
    const { result } = renderHook(() => useLoadMore<Row>(2))
    act(() => result.current.shown(page(1, 2), 5).more())
    const failed = result.current.shown(undefined, undefined)
    expect(failed.items.map((row) => row.id)).toEqual(['r1', 'r2'])
    expect(failed.total).toBe(5)
  })

  it('shows a row an earlier page also held once', () => {
    const { result } = renderHook(() => useLoadMore<Row>(2))
    act(() => result.current.shown(page(1, 2), 5).more())
    const shifted = result.current.shown(page(2, 2), 5)
    expect(shifted.items.map((row) => row.id)).toEqual(['r1', 'r2', 'r3'])
  })
})

// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useRowSelection } from './useRowSelection'

interface Item {
  id: string
}

const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const keyOf = (item: Item) => item.id

describe('useRowSelection', () => {
  it('starts with an empty selection', () => {
    const { result } = renderHook(() => useRowSelection(items, keyOf))
    expect(result.current.selected).toEqual(new Set())
    expect(result.current.allSelected).toBe(false)
    expect(result.current.selectedItems).toEqual([])
  })

  it('toggles a row on and off', () => {
    const { result } = renderHook(() => useRowSelection(items, keyOf))
    act(() => result.current.toggleRow('a'))
    expect(result.current.selected).toEqual(new Set(['a']))
    act(() => result.current.toggleRow('a'))
    expect(result.current.selected).toEqual(new Set())
  })

  it('selects and clears all rows', () => {
    const { result } = renderHook(() => useRowSelection(items, keyOf))
    act(() => result.current.toggleSelectAll())
    expect(result.current.allSelected).toBe(true)
    expect(result.current.selectedItems).toEqual(items)

    act(() => result.current.toggleSelectAll())
    expect(result.current.selected.size).toBe(0)
    expect(result.current.allSelected).toBe(false)
  })

  it('prunes rows that disappear from the list', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items, keyOf), {
      initialProps: { items },
    })
    act(() => result.current.toggleRow('a'))
    act(() => result.current.toggleRow('b'))
    expect(result.current.selected.size).toBe(2)

    rerender({ items: [{ id: 'a' }] })
    expect(result.current.selected).toEqual(new Set(['a']))
  })
})

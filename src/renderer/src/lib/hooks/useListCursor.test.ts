// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useListCursor } from './useListCursor'

interface Item {
  id: string
}

const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const keyOf = (item: Item) => item.id

function keyEvent(key: string, shiftKey = false): ReactKeyboardEvent {
  return { key, shiftKey, preventDefault: vi.fn() } as unknown as ReactKeyboardEvent
}

function setup() {
  const setSelected = vi.fn()
  const toggleRow = vi.fn()
  const onOpen = vi.fn()
  const hook = renderHook(() => useListCursor({ items, keyOf, setSelected, toggleRow, onOpen }))
  return { ...hook, setSelected, toggleRow, onOpen }
}

describe('useListCursor', () => {
  it('moves the cursor with arrow keys and clamps to the list bounds', () => {
    const { result } = setup()

    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    expect(result.current.cursor).toBe(0)
    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    expect(result.current.cursor).toBe(1)
    act(() => result.current.onKeyDown(keyEvent('ArrowUp')))
    expect(result.current.cursor).toBe(0)
    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    expect(result.current.cursor).toBe(2)
  })

  it('toggles the current row on Space and opens it on Enter', () => {
    const { result, toggleRow, onOpen } = setup()

    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    act(() => result.current.onKeyDown(keyEvent(' ')))
    expect(toggleRow).toHaveBeenCalledWith('a')

    act(() => result.current.onKeyDown(keyEvent('Enter')))
    expect(onOpen).toHaveBeenCalledWith(items[0])
  })

  it('selects a range on Shift+Arrow via the setSelected updater', () => {
    const { result, setSelected } = setup()

    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    act(() => result.current.onKeyDown(keyEvent('ArrowDown', true)))
    expect(setSelected).toHaveBeenCalledWith(expect.any(Function))
  })

  it('resets the cursor to null', () => {
    const { result } = setup()

    act(() => result.current.onKeyDown(keyEvent('ArrowDown')))
    expect(result.current.cursor).toBe(0)
    act(() => result.current.reset())
    expect(result.current.cursor).toBeNull()
  })
})

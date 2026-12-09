import { type Dispatch, type SetStateAction, useEffect, useState } from 'react'
import { pruneSelection, toggleKey } from '../selection'

export interface RowSelection<T> {
  selected: Set<string>
  setSelected: Dispatch<SetStateAction<Set<string>>>
  toggleRow: (key: string) => void
  toggleSelectAll: () => void
  allSelected: boolean
  selectedItems: T[]
}

/**
 * Multi-select state for a list of rows, keyed by `keyOf`. Selection of
 * rows that disappear (e.g. after a watch snapshot) is pruned automatically.
 * `keyOf` must be referentially stable (useCallback or a module constant).
 */
export function useRowSelection<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): RowSelection<T> {
  const [selected, setSelected] = useState<Set<string>>(new Set())

  useEffect(() => {
    setSelected((prev) => pruneSelection(prev, new Set(items.map(keyOf))))
  }, [items, keyOf])

  const toggleRow = (key: string) => setSelected((prev) => toggleKey(prev, key))
  const allSelected = items.length > 0 && items.every((item) => selected.has(keyOf(item)))
  const toggleSelectAll = () => setSelected(allSelected ? new Set() : new Set(items.map(keyOf)))
  const selectedItems = items.filter((item) => selected.has(keyOf(item)))

  return { selected, setSelected, toggleRow, toggleSelectAll, allSelected, selectedItems }
}

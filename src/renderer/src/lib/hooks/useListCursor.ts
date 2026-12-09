import {
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type SetStateAction,
  useRef,
  useState,
} from 'react'
import { nextListCursor, selectRange } from '../list-navigation'

export interface ListCursor {
  cursor: number | null
  setCursor: Dispatch<SetStateAction<number | null>>
  /** Clears the cursor and the shift-select anchor (e.g. when the view changes). */
  reset: () => void
  onKeyDown: (e: ReactKeyboardEvent) => void
}

interface Args<T> {
  items: readonly T[]
  keyOf: (item: T) => string
  setSelected: Dispatch<SetStateAction<Set<string>>>
  toggleRow: (key: string) => void
  onOpen: (item: T) => void
}

/**
 * Arrow-key cursor over a list, with Shift+Arrow range selection and
 * Space/Enter handling. The returned `onKeyDown` is recreated each render
 * (like the inline handlers it replaces), so it always sees fresh values.
 */
export function useListCursor<T>({
  items,
  keyOf,
  setSelected,
  toggleRow,
  onOpen,
}: Args<T>): ListCursor {
  const [cursor, setCursor] = useState<number | null>(null)
  const anchorRef = useRef<number | null>(null)

  const reset = () => {
    setCursor(null)
    anchorRef.current = null
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (items.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const clamped = nextListCursor(cursor, items.length, e.key)
      if (e.shiftKey) {
        const anchor = anchorRef.current ?? cursor ?? 0
        setSelected((prev) => selectRange(prev, items.map(keyOf), anchor, clamped))
      }
      anchorRef.current = clamped
      setCursor(clamped)
    } else if (e.key === ' ' && cursor !== null && items[cursor]) {
      e.preventDefault()
      anchorRef.current = cursor
      toggleRow(keyOf(items[cursor]))
    } else if (e.key === 'Enter' && cursor !== null && items[cursor]) {
      onOpen(items[cursor])
    }
  }

  return { cursor, setCursor, reset, onKeyDown }
}

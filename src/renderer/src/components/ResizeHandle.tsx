import { useEffect, useRef } from 'react'

import { useT } from '../store/i18n'

const STORAGE_KEY = 'k8sorganizer-detail-width'
const MIN_WIDTH = 280
/** Space always left for the resource table when the detail panel is maximized. */
const MIN_TABLE_WIDTH = 320
const DEFAULT_WIDTH = 420

/** Max detail panel width: nearly the whole window, minus a usable table. */
function maxWidth(): number {
  return Math.max(MIN_WIDTH, window.innerWidth - MIN_TABLE_WIDTH)
}

export function loadDetailWidth(): number {
  const stored = Number(localStorage.getItem(STORAGE_KEY))
  if (Number.isFinite(stored)) return Math.min(maxWidth(), Math.max(MIN_WIDTH, stored))
  return DEFAULT_WIDTH
}

/** Vertical drag handle that resizes the detail panel; double-click toggles maximize. */
export function ResizeHandle({
  width,
  onResize,
}: {
  width: number
  onResize: (width: number) => void
}) {
  const t = useT()
  const dragging = useRef(false)

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const w = Math.min(maxWidth(), Math.max(MIN_WIDTH, window.innerWidth - e.clientX))
      onResize(w)
    }
    const onUp = () => {
      if (!dragging.current) return
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [onResize])

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const onDoubleClick = () => {
    onResize(width >= maxWidth() - 1 ? DEFAULT_WIDTH : maxWidth())
  }

  return (
    <button
      type="button"
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      title="Drag to resize, double-click to maximize/restore"
      aria-label={t('resize.aria')}
      className="w-1 shrink-0 cursor-col-resize border-0 bg-line transition-colors hover:bg-accent"
    />
  )
}

export function persistDetailWidth(width: number): void {
  localStorage.setItem(STORAGE_KEY, String(width))
}

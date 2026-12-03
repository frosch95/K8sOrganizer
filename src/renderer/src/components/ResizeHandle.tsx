import { useEffect, useRef } from 'react'

import { useT } from '../store/i18n'

/**
 * Vertical drag handle between the table and the detail panel. It only
 * reports the pointer position and double-clicks; the owner turns them into
 * the stored split ratio.
 */
export function ResizeHandle({
  onDragTo,
  onToggleMaximize,
}: {
  /** Called with the pointer's clientX while dragging. */
  onDragTo: (clientX: number) => void
  onToggleMaximize: () => void
}) {
  const t = useT()
  const dragging = useRef(false)

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragging.current) onDragTo(e.clientX)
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
  }, [onDragTo])

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  return (
    <button
      type="button"
      onMouseDown={onMouseDown}
      onDoubleClick={onToggleMaximize}
      title="Drag to resize, double-click to maximize/restore"
      aria-label={t('resize.aria')}
      className="w-1 shrink-0 cursor-col-resize border-0 bg-line transition-colors hover:bg-accent"
    />
  )
}

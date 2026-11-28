import { useEffect, useRef } from 'react'

const STORAGE_KEY = 'k8sorganizer-detail-width'
const MIN_WIDTH = 280
const MAX_WIDTH = 720
const DEFAULT_WIDTH = 420

export function loadDetailWidth(): number {
  const stored = Number(localStorage.getItem(STORAGE_KEY))
  if (Number.isFinite(stored)) return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, stored))
  return DEFAULT_WIDTH
}

/** Vertical drag handle that resizes the detail panel. */
export function ResizeHandle({ onResize }: { onResize: (width: number) => void }) {
  const dragging = useRef(false)

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - e.clientX))
      onResize(width)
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

  return (
    <div
      onMouseDown={onMouseDown}
      title="Drag to resize detail panel"
      className="w-1 shrink-0 cursor-col-resize bg-line transition-colors hover:bg-accent"
    >
      <hr className="h-full w-px border-0 bg-transparent" aria-orientation="vertical" />
    </div>
  )
}

export function persistDetailWidth(width: number): void {
  localStorage.setItem(STORAGE_KEY, String(width))
}

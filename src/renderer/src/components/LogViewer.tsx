import { FitAddon } from '@xterm/addon-fit'
import { type ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Box, ChevronDown, ChevronUp, Download, History, Pause, Play, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LineWidthTracker, tailLines } from '../lib/log-lines'
import { logWrapEnabled, setLogWrapEnabled } from '../lib/settings'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Select } from './ui/select'

type StreamStatus = 'live' | 'ended' | 'error'

const SCROLLBACK = 5000
/**
 * Widest terminal in no-wrap mode. xterm allocates every buffer line at the
 * full column count (about 12 bytes per cell), so 1000 columns x 5000 lines
 * of scrollback is ~60 MB; longer lines are cut off at this width.
 */
const MAX_NOWRAP_COLS = 1000

/** Rendered cell width in CSS px (xterm keeps it internal; no public API). */
function cellWidthOf(term: Terminal): number | undefined {
  const core = (
    term as unknown as {
      _core?: { _renderService?: { dimensions?: { css?: { cell?: { width?: number } } } } }
    }
  )._core
  const width = core?._renderService?.dimensions?.css?.cell?.width
  return width && width > 0 ? width : undefined
}

/**
 * xterm v6 has no wordWrap option. Without wrapping, Auto-Wrap Mode (DECAWM)
 * is turned off so long lines are not broken; the terminal is then made as
 * wide as the longest line and scrolled horizontally. term.reset() restores
 * the default (wrapping), so this must be re-sent after every reset.
 */
function applyWrapMode(term: Terminal, wrap: boolean): void {
  if (!wrap) term.write('\x1b[?7l')
}

/** Live log stream of a pod container, rendered in an xterm terminal. */
export function LogViewer({
  pod,
  namespace,
  container,
  containers,
  onContainerChange,
  previous,
  onTogglePrevious,
}: {
  pod: string
  namespace: string
  container?: string
  /** All containers in the pod, for the selector shown when there are several. */
  containers?: string[]
  onContainerChange?: (container: string) => void
  previous?: boolean
  onTogglePrevious?: () => void
}) {
  const t = useT()
  const scrollDivRef = useRef<HTMLDivElement>(null)
  const termDivRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const widthRef = useRef(new LineWidthTracker())
  const searchRef = useRef<SearchAddon | null>(null)
  const searchOptionsRef = useRef<ISearchOptions>({})
  const bufferRef = useRef('')
  /** Complete received log text (also while paused), used for download. */
  const logDataRef = useRef('')
  const [follow, setFollow] = useState(true)
  const [status, setStatus] = useState<StreamStatus>('live')
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [wrap, setWrap] = useState(logWrapEnabled)
  const wrapRef = useRef(wrap)
  const followRef = useRef(follow)
  followRef.current = follow
  const searchTermRef = useRef(searchTerm)
  searchTermRef.current = searchTerm

  /**
   * Sizes the terminal. Wrapping: fit the panel. No wrapping: widen the
   * terminal element to the longest line seen (up to MAX_NOWRAP_COLS) so the
   * surrounding container can scroll horizontally to the hidden text.
   */
  const layout = useCallback(() => {
    const term = termRef.current
    const fit = fitRef.current
    const el = termDivRef.current
    if (!term || !fit || !el) return
    el.style.width = ''
    const fitted = fit.proposeDimensions()
    if (!fitted || !Number.isFinite(fitted.cols) || fitted.cols < 1) return
    let cols = fitted.cols
    if (!wrapRef.current) {
      // +1: room for the cursor after the longest line.
      const needed = Math.min(widthRef.current.max + 1, MAX_NOWRAP_COLS)
      if (needed > cols) {
        const cell = cellWidthOf(term) ?? el.clientWidth / fitted.cols
        el.style.width = `${Math.ceil(el.offsetWidth + (needed - cols) * cell)}px`
        cols = needed
      }
    }
    // Re-measure: a horizontal scrollbar takes height away from the rows.
    const rows = fit.proposeDimensions()?.rows ?? fitted.rows
    if (term.cols !== cols || term.rows !== rows) term.resize(cols, Math.max(rows, 1))
  }, [])

  /** Clears the terminal and writes the shown log text again (e.g. after a wrap change). */
  const rerender = () => {
    const term = termRef.current
    if (!term) return
    term.reset()
    applyWrapMode(term, wrapRef.current)
    if (scrollDivRef.current) scrollDivRef.current.scrollLeft = 0
    layout()
    // While paused, the buffered tail has not been shown yet.
    const all = logDataRef.current
    const shown = all.slice(0, all.length - bufferRef.current.length)
    term.write(tailLines(shown, SCROLLBACK + term.rows), () => {
      if (searchTermRef.current) {
        searchRef.current?.findNext(searchTermRef.current, searchOptionsRef.current)
      }
      if (followRef.current) term.scrollToBottom()
    })
  }

  const toggleWrap = () => {
    const next = !wrapRef.current
    wrapRef.current = next
    setWrap(next)
    setLogWrapEnabled(next)
    rerender()
  }

  // Create the terminal once, themed from the current CSS variables.
  useEffect(() => {
    if (!termDivRef.current) return
    const styles = getComputedStyle(document.documentElement)
    const cssVar = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback
    const term = new Terminal({
      fontSize: 12,
      fontFamily: 'Consolas, "Courier New", monospace',
      cursorBlink: false,
      scrollback: SCROLLBACK,
      // Kubernetes log chunks use \n; without this the cursor does not
      // return to column 0 and lines overwrite each other.
      convertEol: true,
      // Required for the search addon's match highlight decorations
      // (proposed API in @xterm/addon-search).
      allowProposedApi: true,
      theme: {
        background: cssVar('--bg-panel', '#16171c'),
        foreground: cssVar('--ink', '#f7f8f8'),
        cursor: cssVar('--accent', '#7c86e8'),
      },
    })
    // Explicit copy of the current selection (mouse selection works out of
    // the box; this guarantees Ctrl/Cmd+C writes it to the clipboard).
    term.attachCustomKeyEventHandler((e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection())
        return false
      }
      return true
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    const search = new SearchAddon()
    term.loadAddon(search)
    term.open(termDivRef.current)
    applyWrapMode(term, wrapRef.current)
    termRef.current = term
    fitRef.current = fit
    searchRef.current = search
    layout()
    const warn = cssVar('--warn', '#e0a83c')
    const accent = cssVar('--accent', '#5b8def')
    searchOptionsRef.current = {
      caseSensitive: false,
      decorations: {
        matchBackground: `${warn}55`,
        activeMatchBackground: accent,
        matchOverviewRuler: warn,
        activeMatchColorOverviewRuler: accent,
      },
    }
    // Observe the panel itself: it also changes size when the detail pane
    // is resized, not only with the window.
    const observer = new ResizeObserver(() => layout())
    if (scrollDivRef.current) observer.observe(scrollDivRef.current)
    return () => {
      observer.disconnect()
      term.dispose()
      termRef.current = null
      fitRef.current = null
      searchRef.current = null
    }
  }, [layout])

  // Run/clear the search when the term changes.
  useEffect(() => {
    const search = searchRef.current
    if (!search) return
    if (!searchTerm) {
      search.clearDecorations()
      return
    }
    search.findNext(searchTerm, searchOptionsRef.current)
  }, [searchTerm])

  // (Re)start the log stream when pod, namespace, container or previous changes.
  useEffect(() => {
    const streamId = crypto.randomUUID()
    // Fresh stream: drop everything from the previous one, including the
    // paused buffer, the complete log text and the scrollback.
    termRef.current?.reset()
    if (termRef.current) applyWrapMode(termRef.current, wrapRef.current)
    bufferRef.current = ''
    logDataRef.current = ''
    widthRef.current.reset()
    if (scrollDivRef.current) scrollDivRef.current.scrollLeft = 0
    layout()
    setStatus('live')
    setError(null)
    const offChunk = window.k8sorganizer.onLogsChunk((p) => {
      if (p.streamId !== streamId) return
      logDataRef.current += p.data
      const widest = widthRef.current.push(p.data)
      if (followRef.current) {
        // No wrapping: widen the terminal before a longer line is written,
        // otherwise its overflow would be cut off.
        const term = termRef.current
        if (term && !wrapRef.current && Math.min(widest + 1, MAX_NOWRAP_COLS) > term.cols) {
          layout()
        }
        termRef.current?.write(p.data)
        // Re-run the active search so matches in newly arrived lines are
        // highlighted too; findNext scrolls to the active match, so scroll
        // back to the end afterwards to stay at the newest entries.
        if (searchTermRef.current) {
          searchRef.current?.findNext(searchTermRef.current, searchOptionsRef.current)
        }
        termRef.current?.scrollToBottom()
      } else {
        // Paused: buffer only, nothing new may appear in the window.
        bufferRef.current += p.data
      }
    })
    const offEnd = window.k8sorganizer.onLogsEnded((p) => {
      if (p.streamId === streamId) setStatus('ended')
    })
    window.k8sorganizer
      .getLogs({ pod, namespace, container, streamId, previous })
      .catch((err: Error) => {
        setStatus('error')
        setError(err.message)
      })
    return () => {
      offChunk()
      offEnd()
      void window.k8sorganizer.stopLogs(streamId)
    }
  }, [pod, namespace, container, previous, layout])

  const toggleFollow = () => {
    if (!follow) {
      // Resuming flushes the buffered chunks and jumps to the bottom.
      const buffered = bufferRef.current
      bufferRef.current = ''
      if (buffered) {
        if (!wrapRef.current) layout()
        termRef.current?.write(buffered)
        if (searchTermRef.current) {
          searchRef.current?.findNext(searchTermRef.current, searchOptionsRef.current)
        }
      }
      termRef.current?.scrollToBottom()
    }
    setFollow(!follow)
  }

  const findNext = () => {
    if (searchTerm) searchRef.current?.findNext(searchTerm, searchOptionsRef.current)
  }

  const findPrevious = () => {
    if (searchTerm) searchRef.current?.findPrevious(searchTerm, searchOptionsRef.current)
  }

  const download = () => {
    const blob = new Blob([logDataRef.current], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${namespace}-${pod}${container ? `-${container}` : ''}${previous ? '-previous' : ''}.log`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        {containers && containers.length > 1 && onContainerChange && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Box className="h-3.5 w-3.5 text-ink-2" />
            <Select
              aria-label={t('logs.container')}
              value={container ?? containers[0]}
              onChange={(e) => onContainerChange(e.target.value)}
              className="h-7 max-w-48"
            >
              {containers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        )}
        {onTogglePrevious && (
          <Button
            variant={previous ? 'primary' : 'secondary'}
            size="sm"
            onClick={onTogglePrevious}
            aria-label={t('logs.previousAria')}
            title={t('logs.previousAria')}
          >
            <History className="h-3.5 w-3.5" />
            {previous ? t('logs.previous') : t('logs.current')}
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={toggleFollow}
          aria-label={follow ? t('logs.pauseScroll') : t('logs.resumeScroll')}
          title={follow ? t('logs.pauseScroll') : t('logs.resumeScroll')}
        >
          {follow ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {follow ? t('logs.following') : t('logs.paused')}
        </Button>
        <div className="relative w-48">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-2" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') findNext()
              if (e.key === 'Escape') setSearchTerm('')
            }}
            placeholder={t('logs.searchLogs')}
            aria-label={t('logs.searchLogs')}
            className="h-7 pl-7 pr-12"
          />
          {searchTerm && (
            <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('logs.prevMatch')}
                onClick={findPrevious}
              >
                <ChevronUp className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('logs.nextMatch')}
                onClick={findNext}
              >
                <ChevronDown className="h-3 w-3" />
              </Button>
            </span>
          )}
        </div>
        <label
          className="flex shrink-0 cursor-pointer select-none items-center gap-1.5 text-xs text-ink-2"
          title={t('logs.wrapAria')}
        >
          <input
            type="checkbox"
            checked={wrap}
            onChange={toggleWrap}
            aria-label={t('logs.wrapAria')}
            className="h-3.5 w-3.5 cursor-pointer"
            style={{ accentColor: 'var(--accent)' }}
          />
          {t('logs.wrap')}
        </label>
        <Button
          variant="secondary"
          size="sm"
          onClick={download}
          aria-label={t('logs.downloadAria')}
          title={t('logs.downloadAria')}
        >
          <Download className="h-3.5 w-3.5" /> {t('logs.download')}
        </Button>
        <span className="ml-auto text-xs text-ink-2">
          {status === 'live' && <span className="text-ok">{t('logs.live')}</span>}
          {status === 'ended' && t('logs.streamEnded')}
          {status === 'error' && error && (
            <span className="text-error" title={error}>
              {t('errors.unknown' as never)}
            </span>
          )}
        </span>
      </div>
      {/* The flex item takes exactly the remaining height. The scroller inside
          is absolutely positioned so the terminal's pixel height (rows x line
          height) and the horizontal scrollbar never feed back into the size
          of the panel and its ancestors. Without that, an ancestor could
          grow taller than the visible area and clip the scrollbar.
          No wrapping: the terminal can be wider than the scroller, which then
          shows a horizontal scrollbar. Wrapping: it always fits. */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollDivRef}
          className={`absolute inset-1 overflow-y-hidden ${wrap ? 'overflow-x-hidden' : 'overflow-x-auto'}`}
        >
          {/* No padding here: FitAddon measures this element's border-box
              height, so padding would make the rows overflow it. */}
          <div ref={termDivRef} className="h-full w-full" />
        </div>
      </div>
    </div>
  )
}

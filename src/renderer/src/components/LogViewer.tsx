import { FitAddon } from '@xterm/addon-fit'
import { type ISearchOptions, SearchAddon } from '@xterm/addon-search'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { ChevronDown, ChevronUp, Download, Pause, Play, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Input } from './ui/input'

type StreamStatus = 'live' | 'ended' | 'error'

/** Live log stream of a pod, rendered in an xterm terminal. */
export function LogViewer({
  pod,
  namespace,
  containers,
}: {
  pod: string
  namespace: string
  containers: string[]
}) {
  const t = useT()
  const termDivRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  const searchOptionsRef = useRef<ISearchOptions>({})
  const bufferRef = useRef('')
  /** Complete received log text (also while paused), used for download. */
  const logDataRef = useRef('')
  const [container, setContainer] = useState<string | undefined>(undefined)
  const [follow, setFollow] = useState(true)
  const [status, setStatus] = useState<StreamStatus>('live')
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const followRef = useRef(follow)
  followRef.current = follow
  const searchTermRef = useRef(searchTerm)
  searchTermRef.current = searchTerm

  const effectiveContainer = container ?? containers[0]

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
      scrollback: 5000,
      // Kubernetes log chunks use \n; without this the cursor does not
      // return to column 0 and lines overwrite each other.
      convertEol: true,
      // Required for the search addon's match highlight decorations
      // (proposed API in @xterm/addon-search).
      allowProposedApi: true,
      theme: {
        background: cssVar('--bg-panel', '#14161c'),
        foreground: cssVar('--ink', '#e8eaee'),
        cursor: cssVar('--accent', '#5b8def'),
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
    // xterm v6 has no wordWrap option; disable Auto-Wrap Mode (DECAWM) so
    // long log lines overflow horizontally instead of wrapping. Must be
    // re-sent after every term.reset(), which restores the default modes.
    term.write('\x1b[?7l')
    fit.fit()
    termRef.current = term
    searchRef.current = search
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
    const onResize = () => fit.fit()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      term.dispose()
      termRef.current = null
      searchRef.current = null
    }
  }, [])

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

  // (Re)start the log stream when pod, namespace or container changes.
  useEffect(() => {
    const streamId = crypto.randomUUID()
    // Fresh stream: drop everything from the previous one, including the
    // paused buffer, the complete log text and the scrollback.
    termRef.current?.reset()
    termRef.current?.write('\x1b[?7l')
    bufferRef.current = ''
    logDataRef.current = ''
    setStatus('live')
    setError(null)
    const offChunk = window.k8sorganizer.onLogsChunk((p) => {
      if (p.streamId !== streamId) return
      logDataRef.current += p.data
      if (followRef.current) {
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
      .getLogs({ pod, namespace, container: effectiveContainer, streamId })
      .catch((err: Error) => {
        setStatus('error')
        setError(err.message)
      })
    return () => {
      offChunk()
      offEnd()
      void window.k8sorganizer.stopLogs(streamId)
    }
  }, [pod, namespace, effectiveContainer])

  const toggleFollow = () => {
    if (!follow) {
      // Resuming flushes the buffered chunks and jumps to the bottom.
      const buffered = bufferRef.current
      bufferRef.current = ''
      if (buffered) {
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
    a.download = `${namespace}-${pod}${effectiveContainer ? `-${effectiveContainer}` : ''}.log`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        {containers.length > 1 && (
          <select
            aria-label={t('logs.container')}
            value={effectiveContainer ?? ''}
            onChange={(e) => setContainer(e.target.value)}
            className="h-7 cursor-pointer rounded-md border border-line bg-panel px-2 text-xs text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {containers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <Button
          variant="ghost"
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
              <button
                type="button"
                aria-label={t('logs.prevMatch')}
                onClick={findPrevious}
                className="cursor-pointer rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
              >
                <ChevronUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label={t('logs.nextMatch')}
                onClick={findNext}
                className="cursor-pointer rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
        <Button
          variant="ghost"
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
          {status === 'error' && <span className="text-error">{error ?? 'error'}</span>}
        </span>
      </div>
      <div ref={termDivRef} className="min-h-0 flex-1 overflow-hidden p-1" />
    </div>
  )
}

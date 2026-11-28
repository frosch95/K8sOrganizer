import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Download, Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from './ui/button'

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
  const termDivRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const bufferRef = useRef('')
  /** Complete received log text (also while paused), used for download. */
  const logDataRef = useRef('')
  const [container, setContainer] = useState<string | undefined>(undefined)
  const [follow, setFollow] = useState(true)
  const [status, setStatus] = useState<StreamStatus>('live')
  const [error, setError] = useState<string | null>(null)
  const followRef = useRef(follow)
  followRef.current = follow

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
      theme: {
        background: cssVar('--bg-panel', '#14161c'),
        foreground: cssVar('--ink', '#e8eaee'),
        cursor: cssVar('--accent', '#5b8def'),
      },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(termDivRef.current)
    fit.fit()
    termRef.current = term
    const onResize = () => fit.fit()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      term.dispose()
      termRef.current = null
    }
  }, [])

  // (Re)start the log stream when pod, namespace or container changes.
  useEffect(() => {
    const streamId = crypto.randomUUID()
    // Fresh stream: drop everything from the previous one, including the
    // paused buffer, the complete log text and the scrollback.
    termRef.current?.reset()
    bufferRef.current = ''
    logDataRef.current = ''
    setStatus('live')
    setError(null)
    const offChunk = window.k8sorganizer.onLogsChunk((p) => {
      if (p.streamId !== streamId) return
      logDataRef.current += p.data
      if (followRef.current) {
        termRef.current?.write(p.data)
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
      if (buffered) termRef.current?.write(buffered)
      termRef.current?.scrollToBottom()
    }
    setFollow(!follow)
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
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
        {containers.length > 1 && (
          <select
            aria-label="Container"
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
          aria-label={follow ? 'Pause auto-scroll' : 'Resume auto-scroll'}
          title={follow ? 'Pause auto-scroll' : 'Resume auto-scroll'}
        >
          {follow ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {follow ? 'Following' : 'Paused'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={download}
          aria-label="Download complete log"
          title="Download complete log"
        >
          <Download className="h-3.5 w-3.5" /> Download
        </Button>
        <span className="ml-auto text-xs text-ink-2">
          {status === 'live' && <span className="text-ok">live</span>}
          {status === 'ended' && 'stream ended'}
          {status === 'error' && <span className="text-error">{error ?? 'error'}</span>}
        </span>
      </div>
      <div ref={termDivRef} className="min-h-0 flex-1 overflow-hidden p-1" />
    </div>
  )
}

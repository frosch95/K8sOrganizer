import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Box, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Select } from './ui/select'

type ExecStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

/**
 * Interactive terminal into a pod container via the Kubernetes exec
 * WebSocket subresource. Renders in xterm.js; keystrokes are forwarded
 * as base64 on channel 0 (stdin), output from channels 1/2 is decoded
 * and written to the terminal.
 */
export function ExecTerminal({
  pod,
  namespace,
  container,
  containers,
  onContainerChange,
}: {
  pod: string
  namespace: string
  container: string
  /** All containers in the pod, for the selector shown when there are several. */
  containers?: string[]
  onContainerChange?: (container: string) => void
}) {
  const t = useT()
  const termDivRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const streamIdRef = useRef<string>('')
  // Bumped to force a reconnect without reloading the page.
  const [sessionNonce, setSessionNonce] = useState(0)
  const [status, setStatus] = useState<ExecStatus>('connecting')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const statusRef = useRef(status)
  statusRef.current = status

  // Create the terminal once.
  useEffect(() => {
    if (!termDivRef.current) return
    const styles = getComputedStyle(document.documentElement)
    const cssVar = (name: string, fallback: string) =>
      styles.getPropertyValue(name).trim() || fallback
    const term = new Terminal({
      fontSize: 13,
      fontFamily: 'Consolas, "Courier New", monospace',
      cursorBlink: true,
      scrollback: 5000,
      convertEol: true,
      theme: {
        background: cssVar('--bg-panel', '#16171c'),
        foreground: cssVar('--ink', '#f7f8f8'),
        cursor: cssVar('--accent', '#7c86e8'),
      },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(termDivRef.current)
    fit.fit()
    termRef.current = term

    // Forward keystrokes to the exec stdin channel.
    term.onData((data) => {
      const sid = streamIdRef.current
      if (!sid || statusRef.current !== 'connected') return
      const bytes = new TextEncoder().encode(data)
      let binary = ''
      for (const b of bytes) binary += String.fromCharCode(b)
      void window.k8sorganizer.execInput({ streamId: sid, data: btoa(binary) })
    })

    // Forward terminal resize events.
    term.onResize(({ cols, rows }) => {
      const sid = streamIdRef.current
      if (!sid || statusRef.current !== 'connected') return
      void window.k8sorganizer.execResize({ streamId: sid, cols, rows })
    })

    const onWindowResize = () => fit.fit()
    window.addEventListener('resize', onWindowResize)
    return () => {
      window.removeEventListener('resize', onWindowResize)
      term.dispose()
      termRef.current = null
    }
  }, [])

  // (Re)start the exec session when pod/namespace/container/sessionNonce changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessionNonce intentionally re-triggers the exec session for reconnect
  useEffect(() => {
    const streamId = crypto.randomUUID()
    let active = true
    let ended = false
    streamIdRef.current = streamId
    setStatus('connecting')
    setErrorMsg(null)
    termRef.current?.reset()

    const offData = window.k8sorganizer.onExecData((p) => {
      if (p.streamId !== streamId) return
      const binary = atob(p.data)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      termRef.current?.write(new TextDecoder().decode(bytes))
      if (statusRef.current === 'connecting') setStatus('connected')
    })
    const offEnded = window.k8sorganizer.onExecEnded((p) => {
      if (p.streamId !== streamId) return
      ended = true
      if (p.error) {
        setStatus('error')
        setErrorMsg(p.error)
        termRef.current?.write(`\r\n\x1b[31m${p.error}\x1b[0m\r\n`)
      } else {
        setStatus('disconnected')
        termRef.current?.write(
          `\r\n\x1b[90m[process exited${p.exitCode !== undefined ? ` with code ${p.exitCode}` : ''}]\x1b[0m\r\n`,
        )
      }
    })

    window.k8sorganizer
      .execStart({
        streamId,
        pod,
        namespace,
        container,
        command: ['/bin/sh', '-c', 'command -v bash >/dev/null 2>&1 && exec bash || exec sh'],
        tty: true,
      })
      .then(() => {
        if (!active || ended) return
        setStatus('connected')
        const term = termRef.current
        if (term) {
          void window.k8sorganizer.execResize({ streamId, cols: term.cols, rows: term.rows })
        }
      })
      .catch((err: Error) => {
        if (!active || ended) return
        setStatus('error')
        setErrorMsg(err.message)
        termRef.current?.write(`\r\n\x1b[31m${err.message}\x1b[0m\r\n`)
      })

    return () => {
      active = false
      offData()
      offEnded()
      void window.k8sorganizer.execStop(streamId)
      streamIdRef.current = ''
    }
  }, [pod, namespace, container, sessionNonce])

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        {containers && containers.length > 1 && onContainerChange && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Box className="h-3.5 w-3.5 text-ink-2" />
            <Select
              aria-label={t('logs.container')}
              value={container}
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
        <span className="text-xs text-ink-2">
          {status === 'connecting' && t('terminal.connecting')}
          {status === 'connected' && <span className="text-ok">{t('terminal.connected')}</span>}
          {status === 'disconnected' && t('terminal.disconnected')}
          {status === 'error' && (
            <span className="text-error" title={errorMsg ?? undefined}>
              {t('terminal.error')}: {errorMsg}
            </span>
          )}
        </span>
        <span className="ml-auto text-[11px] text-ink-3">{t('terminal.hint')}</span>
        {(status === 'disconnected' || status === 'error') && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSessionNonce((n) => n + 1)}
            aria-label={t('terminal.reconnect')}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('terminal.reconnect')}
          </Button>
        )}
      </div>
      <div ref={termDivRef} className="min-h-0 flex-1 overflow-hidden p-1" />
    </div>
  )
}

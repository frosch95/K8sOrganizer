import type { PortForwardInfo } from '@shared/ipc'
import { Box, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../store/i18n'
import { useContextName } from '../store/ui'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Select } from './ui/select'

/**
 * All active port forwards, as reported by the main process. Forwards keep
 * running when another pod or cluster is selected, so the main process is
 * the source of truth, not this panel.
 */
function usePortForwards(): PortForwardInfo[] {
  const [forwards, setForwards] = useState<PortForwardInfo[]>([])
  useEffect(() => {
    let alive = true
    const off = window.k8sorganizer.onPortForwardsChanged(setForwards)
    void window.k8sorganizer.portForwardList().then((list) => {
      if (alive) setForwards(list)
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return forwards
}

/**
 * Port-forward management for a pod, shown as its own tab. Has its own
 * container selector (bound to the shared activeTab.container) and lists
 * this pod's active forwards with stop buttons.
 */
export function PortForwardPanel({
  pod,
  namespace,
  containers,
  container,
  containerPorts,
  onContainerChange,
}: {
  pod: string
  namespace: string
  /** All containers in the pod. */
  containers: string[]
  /** Currently selected container (shared with logs/terminal). */
  container: string
  /** Ports exposed by the currently selected container. */
  containerPorts: number[]
  onContainerChange: (container: string) => void
}) {
  const t = useT()
  const [localPort, setLocalPort] = useState('8080')
  const [containerPort, setContainerPort] = useState<number | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const contextName = useContextName()
  const forwards = usePortForwards().filter(
    (f) => f.context === contextName && f.namespace === namespace && f.pod === pod,
  )
  /** Forwards started from this panel; their status events are ours to show. */
  const ownStreams = useRef(new Set<string>())

  // Status of forwards started here: listening ends "starting", errors are shown.
  useEffect(() => {
    const off = window.k8sorganizer.onPortForwardStatus((p) => {
      if (!ownStreams.current.has(p.streamId)) return
      if (p.status === 'listening') {
        setStarting(false)
      } else if (p.status === 'error') {
        setError(p.error ?? t('portforward.error'))
        setStarting(false)
      }
    })
    return off
  }, [t])

  // Reset container port when the container changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional re-run on container change
  useEffect(() => {
    setContainerPort(undefined)
    setError(null)
  }, [container])

  const start = () => {
    const lp = Number.parseInt(localPort, 10)
    if (Number.isNaN(lp) || lp < 1 || lp > 65535) {
      setError(t('portforward.error'))
      return
    }
    if (!containerPort) return
    setStarting(true)
    setError(null)
    const streamId = crypto.randomUUID()
    ownStreams.current.add(streamId)
    window.k8sorganizer
      .portForwardStart({
        streamId,
        pod,
        namespace,
        container,
        containerPort,
        localPort: lp,
      })
      .catch((err: Error) => {
        setError(err.message)
        setStarting(false)
      })
  }

  // The main process reports the updated list after stopping.
  const stopForward = (streamId: string) => {
    void window.k8sorganizer.portForwardStop(streamId)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        {containers.length > 1 && (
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
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={65535}
            value={localPort}
            onChange={(e) => setLocalPort(e.target.value)}
            className="h-7 w-24"
            aria-label={t('portforward.localPort')}
            placeholder={t('portforward.localPort')}
          />
          <span className="text-ink-3">→</span>
          {containerPorts.length > 0 ? (
            <Select
              value={containerPort !== undefined ? String(containerPort) : ''}
              onChange={(e) => setContainerPort(Number(e.target.value))}
              className="h-7 w-32"
              aria-label={t('portforward.containerPort')}
            >
              <option value="">{t('portforward.selectPort')}</option>
              {containerPorts.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          ) : (
            <span className="text-xs text-ink-2">{t('portforward.noContainerPorts')}</span>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={starting || !containerPort || containerPorts.length === 0}
            onClick={start}
          >
            {starting ? t('portforward.starting') : t('portforward.start')}
          </Button>
        </div>
      </div>
      {error && (
        <div className="border-b border-line bg-error/10 px-4 py-2 text-xs text-error">{error}</div>
      )}
      <div className="flex-1 overflow-auto p-4">
        {forwards.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-2">{t('portforward.description')}</p>
        ) : (
          <>
            <h4 className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
              {t('portforward.active')}
            </h4>
            <div className="flex flex-col gap-1">
              {forwards.map((f) => (
                <div
                  key={f.streamId}
                  className="flex items-center gap-2 rounded-lg border border-line bg-app px-3 py-2 text-xs"
                >
                  <span className="font-mono text-ink">127.0.0.1:{f.localPort}</span>
                  <span className="text-ink-3">→</span>
                  <span className="text-ink-2">
                    {f.container ? `${f.container}:` : ''}
                    {f.containerPort}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ml-auto"
                    aria-label={t('portforward.stopAria')}
                    onClick={() => stopForward(f.streamId)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

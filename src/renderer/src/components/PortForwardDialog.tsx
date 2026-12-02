import { useEffect, useState } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Select } from './ui/select'

interface ActiveForward {
  streamId: string
  localPort: number
  containerPort: number
}

/**
 * Dialog to start/stop port-forwards from a local port to a container port
 * of the selected pod. Active forwards are listed and can be stopped.
 */
export function PortForwardDialog({
  open,
  onOpenChange,
  pod,
  namespace,
  container,
  containerPorts,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pod: string
  namespace: string
  container: string
  containerPorts: number[]
}) {
  const t = useT()
  const [localPort, setLocalPort] = useState('8080')
  const [containerPort, setContainerPort] = useState<number | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [forwards, setForwards] = useState<ActiveForward[]>([])

  // Track port-forward status events while the dialog is open.
  useEffect(() => {
    if (!open) return
    const off = window.k8sorganizer.onPortForwardStatus((p) => {
      if (p.status === 'listening' && p.localPort !== undefined) {
        const lp = p.localPort
        setForwards((prev) => {
          if (prev.some((f) => f.streamId === p.streamId)) return prev
          return [
            ...prev,
            {
              streamId: p.streamId,
              localPort: lp,
              containerPort: containerPort ?? 0,
            },
          ]
        })
        setStarting(false)
      } else if (p.status === 'error') {
        setError(p.error ?? t('portforward.error'))
        setStarting(false)
      }
    })
    return off
  }, [open, containerPort, t])

  // Reset when the dialog closes.
  useEffect(() => {
    if (!open) {
      setError(null)
      setStarting(false)
    }
  }, [open])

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
    window.k8sorganizer
      .portForwardStart({
        streamId,
        pod,
        namespace,
        containerPort,
        localPort: lp,
      })
      .catch((err: Error) => {
        setError(err.message)
        setStarting(false)
      })
  }

  const stopForward = (streamId: string) => {
    void window.k8sorganizer.portForwardStop(streamId)
    setForwards((prev) => prev.filter((f) => f.streamId !== streamId))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{t('portforward.title')}</DialogTitle>
        <DialogDescription>{t('portforward.description')}</DialogDescription>
        <div className="mt-4 flex items-end gap-2">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-ink-2" htmlFor="pf-local">
              {t('portforward.localPort')}
            </label>
            <Input
              id="pf-local"
              type="number"
              min={1}
              max={65535}
              value={localPort}
              onChange={(e) => setLocalPort(e.target.value)}
              className="w-28"
            />
          </div>
          <span className="pb-2 text-ink-3">→</span>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-ink-2" htmlFor="pf-container">
              {t('portforward.containerPort')}
            </label>
            {containerPorts.length > 0 ? (
              <Select
                id="pf-container"
                value={containerPort !== undefined ? String(containerPort) : ''}
                onChange={(e) => setContainerPort(Number(e.target.value))}
                className="w-32"
              >
                <option value="">{t('portforward.selectPort')}</option>
                {containerPorts.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            ) : (
              <span className="pb-2 text-xs text-ink-2">{t('portforward.noContainerPorts')}</span>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={starting || !containerPort || containerPorts.length === 0}
            onClick={start}
          >
            {starting ? t('portforward.starting') : t('portforward.start')}
          </Button>
        </div>
        {error && <p className="mt-2 text-xs text-error">{error}</p>}
        {forwards.length > 0 && (
          <div className="mt-4">
            <p className="pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
              {t('portforward.active')}
            </p>
            <div className="max-h-32 overflow-auto rounded-md border border-line">
              {forwards.map((f) => (
                <div
                  key={f.streamId}
                  className="flex items-center gap-2 border-b border-line px-2 py-1.5 text-xs last:border-0"
                >
                  <span className="text-ink-2">
                    127.0.0.1:{f.localPort} → {container}:{f.containerPort}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="ml-auto"
                    aria-label={t('portforward.stopAria')}
                    onClick={() => stopForward(f.streamId)}
                  >
                    {t('portforward.stop')}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

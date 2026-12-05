import type { UpdateStatusPayload } from '@shared/ipc'
import { useEffect, useState } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'

export function UpdateDialog() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<UpdateStatusPayload>({
    state: 'idle',
    currentVersion: '',
  })

  useEffect(() => {
    void window.k8sorganizer.getUpdateStatus().then((initial) => {
      setStatus(initial)
      if (initial.state === 'available' || initial.state === 'downloaded') setOpen(true)
    })

    const off = window.k8sorganizer.onUpdateStatus((next) => {
      setStatus(next)
      if (next.state === 'available' || next.state === 'downloaded') setOpen(true)
    })

    const check = () => {
      setOpen(true)
      void window.k8sorganizer.checkForUpdates()
    }
    window.addEventListener('k8s:check-for-updates', check)
    return () => {
      off()
      window.removeEventListener('k8s:check-for-updates', check)
    }
  }, [])

  const checking = status.state === 'checking'
  const downloading = status.state === 'downloading'
  const available = status.state === 'available'
  const downloaded = status.state === 'downloaded'
  const percent = Math.max(0, Math.min(100, status.percent ?? 0))

  let description = t('update.idle')
  if (checking) description = t('update.checking')
  else if (available) description = t('update.available', { version: status.version ?? '' })
  else if (downloading) description = t('update.downloading', { percent: percent.toFixed(0) })
  else if (downloaded) description = t('update.downloaded', { version: status.version ?? '' })
  else if (status.state === 'not-available') description = t('update.upToDate')
  else if (status.state === 'error') description = status.message || t('update.error')

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>{t('update.title')}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>

        {downloading && (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          {available && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void window.k8sorganizer.downloadUpdate()}
            >
              {t('update.download')}
            </Button>
          )}
          {downloaded && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void window.k8sorganizer.installUpdate()}
            >
              {t('update.installRestart')}
            </Button>
          )}
          {(checking || downloading) && (
            <Button variant="secondary" size="sm" disabled>
              {t('common.loading')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
            {t('common.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

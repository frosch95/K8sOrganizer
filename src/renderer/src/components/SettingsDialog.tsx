import type { AppInfo } from '@shared/ipc'
import { useEffect, useState } from 'react'
import { useI18nStore, useT } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Select } from './ui/select'
import { Separator } from './ui/separator'

interface SettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Opens the kubeconfig management dialog on top. */
  onManageKubeconfig: () => void
}

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="px-1 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-2 first:pt-0">
      {children}
    </p>
  )
}

/** In-app settings: appearance, kubeconfig access and the About section. */
export function SettingsDialog({ open, onOpenChange, onManageKubeconfig }: SettingsDialogProps) {
  const t = useT()
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)
  const locale = useI18nStore((s) => s.locale)
  const setLocale = useI18nStore((s) => s.setLocale)

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [autoUpdate, setAutoUpdate] = useState(true)
  useEffect(() => {
    if (!open) return
    void window.k8sorganizer
      .getAppInfo()
      .then(setAppInfo)
      .catch((err) => console.error('Failed to load app info:', err))
    void window.k8sorganizer
      .getAutoUpdateEnabled()
      .then(setAutoUpdate)
      .catch((err) => console.error('Failed to load auto-update setting:', err))
  }, [open])

  const onToggleAutoUpdate = (enabled: boolean) => {
    setAutoUpdate(enabled)
    void window.k8sorganizer.setAutoUpdateEnabled(enabled).catch((err) => {
      console.error('Failed to save auto-update setting:', err)
      setAutoUpdate(!enabled)
    })
  }

  const checkForUpdates = () => {
    onOpenChange(false)
    window.dispatchEvent(new CustomEvent('k8s:check-for-updates'))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{t('settings.title')}</DialogTitle>
        <DialogDescription>{t('settings.description')}</DialogDescription>

        <SectionLabel>{t('settings.general')}</SectionLabel>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.theme')}</span>
          <Select
            aria-label={t('settings.theme')}
            value={theme}
            onChange={(e) => {
              if (e.target.value !== theme) toggleTheme()
            }}
          >
            <option value="dark">{t('settings.themeDark')}</option>
            <option value="light">{t('settings.themeLight')}</option>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.language')}</span>
          <Select
            aria-label={t('settings.language')}
            value={locale}
            onChange={(e) => setLocale(e.target.value === 'de' ? 'de' : 'en')}
          >
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.kubeconfig')}</span>
          <Button variant="secondary" size="sm" onClick={onManageKubeconfig}>
            {t('settings.manageKubeconfig')}
          </Button>
        </div>

        <Separator className="my-2" />
        <SectionLabel>{t('settings.about')}</SectionLabel>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.version')}</span>
          <span className="font-mono text-xs tabular text-ink-2">{appInfo?.version ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.license')}</span>
          <span className="text-xs text-ink-2">{appInfo?.license ?? '—'}</span>
        </div>
        {appInfo?.repositoryUrl && (
          <div className="flex items-center justify-between gap-4 px-1 py-1">
            <span className="text-xs text-ink">{t('settings.repository')}</span>
            <a
              href={appInfo.repositoryUrl}
              target="_blank"
              rel="noreferrer"
              className="truncate text-xs text-accent hover:underline"
            >
              {appInfo.repositoryUrl.replace(/^https?:\/\//, '')}
            </a>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.commit')}</span>
          <span className="font-mono text-xs tabular text-ink-2">{appInfo?.commit ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.buildDate')}</span>
          <span className="text-xs tabular text-ink-2">
            {appInfo?.buildDate && appInfo.buildDate !== 'dev'
              ? new Date(appInfo.buildDate).toLocaleString(locale === 'de' ? 'de-DE' : 'en-US')
              : (appInfo?.buildDate ?? '—')}
          </span>
        </div>

        <Separator className="my-2" />
        <SectionLabel>{t('settings.updates')}</SectionLabel>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <label htmlFor="settings-auto-update" className="cursor-pointer text-xs text-ink">
            {t('settings.autoUpdate')}
          </label>
          <input
            id="settings-auto-update"
            type="checkbox"
            checked={autoUpdate}
            onChange={(e) => onToggleAutoUpdate(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer"
          />
        </div>
        <div className="flex items-center justify-between gap-4 px-1 py-1">
          <span className="text-xs text-ink">{t('settings.checkNow')}</span>
          <Button variant="secondary" size="sm" onClick={checkForUpdates}>
            {t('settings.checkForUpdates')}
          </Button>
        </div>

        <div className="mt-4 flex justify-end">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

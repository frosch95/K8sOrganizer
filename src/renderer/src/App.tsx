import type { KubeContextInfo } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { Command, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CommandPalette } from './components/CommandPalette'
import { HelmReleaseDetail } from './components/HelmReleaseDetail'
import { HelmReleases } from './components/HelmReleases'
import { loadDetailWidth, persistDetailWidth, ResizeHandle } from './components/ResizeHandle'
import { ResourceDetail } from './components/ResourceDetail'
import { ResourceTable } from './components/ResourceTable'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { Toasts } from './components/Toasts'
import { TooltipProvider } from './components/ui/tooltip'
import { dismissPaletteHint, paletteHintSeen, updateSettings } from './lib/settings'
import { useI18nStore, useT } from './store/i18n'
import { useThemeStore } from './store/theme'
import { useUiStore } from './store/ui'

export default function App() {
  const [contexts, setContexts] = useState<KubeContextInfo[]>([])
  const [detailWidth, setDetailWidth] = useState(loadDetailWidth)
  const [hintSeen, setHintSeen] = useState(paletteHintSeen)
  const t = useT()
  const connection = useUiStore((s) => s.connection)
  const view = useUiStore((s) => s.view)
  const queryClient = useQueryClient()

  useEffect(() => {
    window.k8sorganizer
      .listContexts()
      .then(setContexts)
      .catch((err) => console.error('Failed to list kubeconfig contexts:', err))
  }, [])

  // Watch snapshots: ResourceTable writes the fresh list into the query cache
  // itself; here only the (small, per-resource) event lists are refreshed.
  useEffect(() => {
    const handler = () => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      useUiStore.getState().setLastUpdated(Date.now())
    }
    window.addEventListener('k8s:refresh', handler)
    return () => window.removeEventListener('k8s:refresh', handler)
  }, [queryClient])

  // Application-menu actions arrive from the main process via IPC.
  useEffect(() => {
    const off = window.k8sorganizer.onMenuAction((action) => {
      if (action === 'toggle-theme') useThemeStore.getState().toggle()
      else if (action === 'toggle-locale') {
        const { locale, setLocale } = useI18nStore.getState()
        setLocale(locale === 'en' ? 'de' : 'en')
      } else if (action === 'command-palette') {
        window.dispatchEvent(new CustomEvent('k8s:open-palette'))
      } else if (action === 'disconnect') {
        void window.k8sorganizer.disconnect()
      }
    })
    return off
  }, [])

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col bg-app text-ink">
        <div className="flex flex-1 overflow-hidden">
          <Sidebar contexts={contexts} />
          <main className="flex flex-1 flex-col overflow-hidden">
            {!hintSeen && (
              <div className="flex items-center gap-2 border-b border-line bg-elevated px-4 py-1.5 text-[11px] text-ink-2">
                <Command className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span>{t('app.paletteHint')}</span>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={() => {
                    dismissPaletteHint()
                    setHintSeen(true)
                  }}
                  className="ml-auto shrink-0 rounded p-0.5 hover:bg-hover hover:text-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
            <div className="flex-1 overflow-hidden">
              {view === 'helm' ? <HelmReleases /> : <ResourceTable />}
            </div>
          </main>
          {connection && (
            <>
              <ResizeHandle
                width={detailWidth}
                onResize={(w) => {
                  setDetailWidth(w)
                  persistDetailWidth(w)
                  updateSettings({ detailWidth: w })
                }}
              />
              <div className="shrink-0 border-l border-line" style={{ width: detailWidth }}>
                {view === 'helm' ? <HelmReleaseDetail /> : <ResourceDetail />}
              </div>
            </>
          )}
        </div>
        <StatusBar />
        <Toasts />
        <CommandPalette contexts={contexts} />
      </div>
    </TooltipProvider>
  )
}

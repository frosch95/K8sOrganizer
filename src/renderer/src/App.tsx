import type { KubeContextInfo } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { Command, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnalysisPage } from './components/AnalysisPage'
import { CommandPalette } from './components/CommandPalette'
import { HelmReleaseDetail } from './components/HelmReleaseDetail'
import { HelmReleases } from './components/HelmReleases'
import { ResizeHandle } from './components/ResizeHandle'
import { ResourceDetail } from './components/ResourceDetail'
import { ResourceTable } from './components/ResourceTable'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { Toasts } from './components/Toasts'
import { UpdateDialog } from './components/UpdateDialog'
import { TooltipProvider } from './components/ui/tooltip'
import { dismissPaletteHint, loadSettings, paletteHintSeen, updateSettings } from './lib/settings'
import {
  DEFAULT_DETAIL_RATIO,
  MIN_DETAIL_WIDTH,
  MIN_TABLE_WIDTH,
  ratioForWidth,
  toggledRatio,
} from './lib/split'
import { useI18nStore, useT } from './store/i18n'
import { useThemeStore } from './store/theme'
import { useUiStore } from './store/ui'

export default function App() {
  const [contexts, setContexts] = useState<KubeContextInfo[]>([])
  /** Shared width of table + detail panel (the sidebar is not part of the split). */
  const splitAreaRef = useRef<HTMLDivElement>(null)
  const [detailRatio, setDetailRatio] = useState<number | null>(() => loadSettings().detailRatio)
  const ratio = detailRatio ?? DEFAULT_DETAIL_RATIO

  const applyRatio = useCallback((next: number) => {
    setDetailRatio(next)
    updateSettings({ detailRatio: next })
  }, [])

  // One-time migration: older versions stored an absolute width in px.
  useLayoutEffect(() => {
    if (detailRatio !== null) return
    const { detailWidth } = loadSettings()
    const areaWidth = splitAreaRef.current?.getBoundingClientRect().width ?? 0
    if (detailWidth !== null && areaWidth > 0) applyRatio(ratioForWidth(detailWidth, areaWidth))
  }, [detailRatio, applyRatio])

  const onDragTo = useCallback(
    (clientX: number) => {
      const area = splitAreaRef.current?.getBoundingClientRect()
      if (area) applyRatio(ratioForWidth(area.right - clientX, area.width))
    },
    [applyRatio],
  )

  const onToggleMaximize = () => {
    const areaWidth = splitAreaRef.current?.getBoundingClientRect().width ?? 0
    applyRatio(toggledRatio(ratio, areaWidth))
  }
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

  // Reload the context list whenever the kubeconfig changes on disk.
  useEffect(() => {
    const off = window.k8sorganizer.onKubeConfigChanged(() => {
      window.k8sorganizer
        .listContexts()
        .then(setContexts)
        .catch((err) => console.error('Failed to list kubeconfig contexts:', err))
    })
    return off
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
      } else if (action === 'check-for-updates') {
        window.dispatchEvent(new CustomEvent('k8s:check-for-updates'))
      }
    })
    return off
  }, [])

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col bg-app text-ink">
        <div className="flex flex-1 overflow-hidden">
          <Sidebar contexts={contexts} />
          <div ref={splitAreaRef} className="flex min-w-0 flex-1 overflow-hidden">
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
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
                {view === 'analysis' ? (
                  <AnalysisPage />
                ) : view === 'helm' ? (
                  <HelmReleases />
                ) : (
                  <ResourceTable />
                )}
              </div>
            </main>
            {connection && view !== 'analysis' && (
              <>
                <ResizeHandle onDragTo={onDragTo} onToggleMaximize={onToggleMaximize} />
                {/* The ratio is applied as a percentage, so the split keeps its
                  proportions when the window is resized; CSS enforces the
                  pixel limits (min-width wins over max-width on tiny windows). */}
                <div
                  className="shrink-0 border-l border-line"
                  style={{
                    width: `${ratio * 100}%`,
                    minWidth: MIN_DETAIL_WIDTH,
                    maxWidth: `calc(100% - ${MIN_TABLE_WIDTH}px)`,
                  }}
                >
                  {view === 'helm' ? <HelmReleaseDetail /> : <ResourceDetail />}
                </div>
              </>
            )}
          </div>
        </div>
        <StatusBar />
        <Toasts />
        <UpdateDialog />
        <CommandPalette contexts={contexts} />
      </div>
    </TooltipProvider>
  )
}

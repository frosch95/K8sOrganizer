import type { KubeContextInfo } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { CommandPalette } from './components/CommandPalette'
import { HelmReleaseDetail } from './components/HelmReleaseDetail'
import { HelmReleases } from './components/HelmReleases'
import { loadDetailWidth, persistDetailWidth, ResizeHandle } from './components/ResizeHandle'
import { ResourceDetail } from './components/ResourceDetail'
import { ResourceTable } from './components/ResourceTable'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TooltipProvider } from './components/ui/tooltip'
import { useUiStore } from './store/ui'

export default function App() {
  const [contexts, setContexts] = useState<KubeContextInfo[]>([])
  const [detailWidth, setDetailWidth] = useState(loadDetailWidth)
  const connection = useUiStore((s) => s.connection)
  const view = useUiStore((s) => s.view)
  const queryClient = useQueryClient()

  useEffect(() => {
    window.k8sorganizer
      .listContexts()
      .then(setContexts)
      .catch((err) => console.error('Failed to list kubeconfig contexts:', err))
  }, [])

  // Watch events invalidate cached resource lists and event lists.
  useEffect(() => {
    const handler = () => {
      queryClient.invalidateQueries({ queryKey: ['resources'] })
      queryClient.invalidateQueries({ queryKey: ['events'] })
    }
    window.addEventListener('k8s:refresh', handler)
    return () => window.removeEventListener('k8s:refresh', handler)
  }, [queryClient])

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col bg-app text-ink">
        <div className="flex flex-1 overflow-hidden">
          <Sidebar contexts={contexts} />
          <main className="flex-1 overflow-hidden">
            {view === 'helm' ? <HelmReleases /> : <ResourceTable />}
          </main>
          {connection && (
            <>
              <ResizeHandle
                width={detailWidth}
                onResize={(w) => {
                  setDetailWidth(w)
                  persistDetailWidth(w)
                }}
              />
              <div className="shrink-0 border-l border-line" style={{ width: detailWidth }}>
                {view === 'helm' ? <HelmReleaseDetail /> : <ResourceDetail />}
              </div>
            </>
          )}
        </div>
        <StatusBar />
        <CommandPalette contexts={contexts} />
      </div>
    </TooltipProvider>
  )
}

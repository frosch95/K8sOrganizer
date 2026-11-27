import type { KubeContextInfo } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ResourceDetail } from './components/ResourceDetail'
import { ResourceTable } from './components/ResourceTable'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { useUiStore } from './store/ui'

export default function App() {
  const [contexts, setContexts] = useState<KubeContextInfo[]>([])
  const connection = useUiStore((s) => s.connection)
  const queryClient = useQueryClient()

  useEffect(() => {
    window.k8sorganizer
      .listContexts()
      .then(setContexts)
      .catch((err) => console.error('Failed to list kubeconfig contexts:', err))
  }, [])

  // Watch events invalidate cached resource lists.
  useEffect(() => {
    const handler = () => queryClient.invalidateQueries({ queryKey: ['resources'] })
    window.addEventListener('k8s:refresh', handler)
    return () => window.removeEventListener('k8s:refresh', handler)
  }, [queryClient])

  return (
    <div className="flex h-full flex-col bg-app text-ink">
      <div className="flex flex-1 overflow-hidden">
        <Sidebar contexts={contexts} />
        <main className="flex-1 overflow-hidden">
          <ResourceTable />
        </main>
        {connection && (
          <div className="w-[420px] shrink-0 border-l border-line">
            <ResourceDetail />
          </div>
        )}
      </div>
      <StatusBar />
    </div>
  )
}

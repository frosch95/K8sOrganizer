import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useUiStore } from '../store/ui'
import { HelmInstallDialog } from './HelmInstallDialog'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { YamlEditor } from './YamlEditor'

type Tab = 'manifest' | 'values' | 'history' | 'notes'

export function HelmReleaseDetail() {
  const { helmRelease, setHelmRelease } = useUiStore()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('manifest')
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [uninstallOpen, setUninstallOpen] = useState(false)

  const uninstall = useMutation({
    mutationFn: () =>
      window.k8sorganizer.helmUninstall({
        name: helmRelease?.name ?? '',
        namespace: helmRelease?.namespace ?? '',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['helm-releases'] })
      setHelmRelease(null)
    },
  })

  const { data, error, isLoading } = useQuery({
    queryKey: ['helm-detail', helmRelease?.namespace, helmRelease?.name],
    queryFn: () =>
      window.k8sorganizer.helmReleaseDetail({
        name: helmRelease?.name ?? '',
        namespace: helmRelease?.namespace ?? '',
      }),
    enabled: !!helmRelease,
  })

  if (!helmRelease) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-xs text-ink-2">
        Select a release to see its details.
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-4 py-2">
        <h3 className="truncate text-sm font-semibold text-ink">
          {helmRelease.namespace}/{helmRelease.name}
        </h3>
        {data && (
          <p className="mt-0.5 text-xs text-ink-2">
            rev {data.revision} · {data.chart}
            {data.appVersion ? ` · app ${data.appVersion}` : ''}
          </p>
        )}
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setUpgradeOpen(true)}>
            Upgrade
          </Button>
          <Button size="sm" variant="danger" onClick={() => setUninstallOpen(true)}>
            Uninstall
          </Button>
        </div>
        {uninstall.error && (
          <p className="mt-1 text-xs text-error">{(uninstall.error as Error).message}</p>
        )}
      </div>
      <HelmInstallDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        mode="upgrade"
        initial={{ name: helmRelease.name, namespace: helmRelease.namespace, chart: '' }}
      />
      <Dialog open={uninstallOpen} onOpenChange={setUninstallOpen}>
        <DialogContent>
          <DialogTitle>Uninstall {helmRelease.name}</DialogTitle>
          <DialogDescription>
            This removes all resources of release {helmRelease.namespace}/{helmRelease.name} from
            the cluster.
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setUninstallOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={uninstall.isPending}
              onClick={() => uninstall.mutate()}
            >
              {uninstall.isPending ? 'Uninstalling...' : 'Uninstall'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {isLoading && <p className="p-4 text-xs text-ink-2">Loading...</p>}
      {error && <p className="p-4 text-xs text-error">Error: {(error as Error).message}</p>}
      {data && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mx-4 mt-2 border-b border-line">
            <TabsTrigger value="manifest">Manifest</TabsTrigger>
            <TabsTrigger value="values">Values</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
          </TabsList>
          <TabsContent value="manifest" className="min-h-0 flex-1">
            <YamlEditor value={data.manifest || '# no manifest'} readOnly />
          </TabsContent>
          <TabsContent value="values" className="min-h-0 flex-1">
            <YamlEditor value={data.values || '# no values'} readOnly />
          </TabsContent>
          <TabsContent value="history" className="flex-1 overflow-auto p-4">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-ink-2">
                  <th className="pb-1">Rev</th>
                  <th className="pb-1">Status</th>
                  <th className="pb-1">Chart</th>
                  <th className="pb-1">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.revision} className="border-t border-line">
                    <td className="py-1">{h.revision}</td>
                    <td className="py-1">
                      <Badge
                        variant={
                          h.status === 'deployed' ? 'ok' : h.status === 'failed' ? 'error' : 'warn'
                        }
                      >
                        {h.status}
                      </Badge>
                    </td>
                    <td className="py-1">{h.chart}</td>
                    <td className="py-1">
                      {h.updated ? new Date(h.updated).toLocaleString() : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TabsContent>
          <TabsContent value="notes" className="flex-1 overflow-auto p-4">
            <pre className="whitespace-pre-wrap text-xs text-ink">{data.notes || 'No notes.'}</pre>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

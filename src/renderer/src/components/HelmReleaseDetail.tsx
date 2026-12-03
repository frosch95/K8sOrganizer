import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useT } from '../store/i18n'
import { useContextName, useUiStore } from '../store/ui'
import { HelmInstallDialog } from './HelmInstallDialog'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { ErrorMessage } from './ui/error-message'
import { LoadingState } from './ui/loading'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { YamlEditor } from './YamlEditor'

type Tab = 'manifest' | 'values' | 'history' | 'notes'

export function HelmReleaseDetail() {
  const t = useT()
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

  const contextName = useContextName()
  const { data, error, isLoading } = useQuery({
    queryKey: ['helm-detail', contextName, helmRelease?.namespace, helmRelease?.name],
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
        {t('helm.selectRelease')}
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
          <Button size="sm" variant="secondary" onClick={() => setUpgradeOpen(true)}>
            {t('helm.upgrade')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => setUninstallOpen(true)}>
            {t('helm.uninstall')}
          </Button>
        </div>
        {uninstall.error && (
          <div className="mt-1">
            <ErrorMessage message={(uninstall.error as Error).message} />
          </div>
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
          <DialogTitle>{t('helm.uninstallTitle', { name: helmRelease.name })}</DialogTitle>
          <DialogDescription>{t('helm.uninstallDesc')}</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setUninstallOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={uninstall.isPending}
              onClick={() => uninstall.mutate()}
            >
              {uninstall.isPending ? t('helm.uninstalling') : t('helm.uninstall')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {isLoading && <LoadingState label={t('common.loading')} />}
      {error && (
        <div className="p-4">
          <ErrorMessage message={(error as Error).message} />
        </div>
      )}
      {data && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mx-4 mt-2 overflow-x-auto border-b border-line">
            <TabsTrigger value="manifest">{t('helm.manifest')}</TabsTrigger>
            <TabsTrigger value="values">{t('helm.values')}</TabsTrigger>
            <TabsTrigger value="history">{t('helm.history')}</TabsTrigger>
            <TabsTrigger value="notes">{t('helm.notes')}</TabsTrigger>
          </TabsList>
          <TabsContent value="manifest" className="min-h-0 flex-1">
            <YamlEditor value={data.manifest || '# no manifest'} readOnly />
          </TabsContent>
          <TabsContent value="values" className="min-h-0 flex-1">
            <YamlEditor value={data.values || '# no values'} readOnly />
          </TabsContent>
          <TabsContent value="history" className="flex-1 overflow-auto p-4">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>{t('helm.colRev')}</TableHead>
                  <TableHead>{t('helm.colStatus')}</TableHead>
                  <TableHead>{t('helm.colChart')}</TableHead>
                  <TableHead>{t('helm.colUpdated')}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {data.history.map((h) => (
                  <TableRow key={h.revision} className="cursor-default hover:bg-transparent">
                    <TableCell>{h.revision}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          h.status === 'deployed' ? 'ok' : h.status === 'failed' ? 'error' : 'warn'
                        }
                      >
                        {h.status}
                      </Badge>
                    </TableCell>
                    <TableCell>{h.chart}</TableCell>
                    <TableCell>{h.updated ? new Date(h.updated).toLocaleString() : '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TabsContent>
          <TabsContent value="notes" className="flex-1 overflow-auto p-4">
            <pre className="whitespace-pre-wrap text-xs text-ink">{data.notes || 'No notes.'}</pre>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

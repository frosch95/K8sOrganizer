import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useT } from '../store/i18n'
import { useContextName } from '../store/ui'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { ErrorMessage } from './ui/error-message'
import { Input } from './ui/input'
import { Select } from './ui/select'
import { YamlEditor } from './YamlEditor'

export interface HelmDialogInitial {
  name?: string
  namespace?: string
  chart?: string
}

/** Dialog for helm install (empty) and upgrade (prefilled name/namespace). */
export function HelmInstallDialog({
  open,
  onOpenChange,
  mode,
  initial,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'install' | 'upgrade'
  initial?: HelmDialogInitial
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [name, setName] = useState(initial?.name ?? '')
  const [namespace, setNamespace] = useState(initial?.namespace ?? 'default')
  const [chart, setChart] = useState(initial?.chart ?? '')
  const [valuesYaml, setValuesYaml] = useState('')

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? '')
      setNamespace(initial?.namespace ?? 'default')
      setChart(initial?.chart ?? '')
      setValuesYaml('')
    }
  }, [open, initial])

  const contextName = useContextName()
  const { data: namespaces } = useQuery({
    queryKey: ['namespaces', contextName],
    queryFn: () => window.k8sorganizer.listNamespaces(),
  })

  const mutation = useMutation({
    mutationFn: (args: { name: string; namespace: string; chart: string; valuesYaml?: string }) =>
      mode === 'install'
        ? window.k8sorganizer.helmInstall(args)
        : window.k8sorganizer.helmUpgrade(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['helm-releases'] })
      queryClient.invalidateQueries({ queryKey: ['helm-detail'] })
      onOpenChange(false)
    },
  })

  const submit = () => {
    if (!name.trim() || !chart.trim()) return
    mutation.mutate({
      name: name.trim(),
      namespace: namespace.trim() || 'default',
      chart: chart.trim(),
      valuesYaml,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle>
          {mode === 'install' ? t('helm.installTitle') : t('helm.upgradeTitle', { name })}
        </DialogTitle>
        <DialogDescription>
          {mode === 'install' ? t('helm.installDesc') : t('helm.upgradeDesc')}
        </DialogDescription>
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            {t('helm.releaseName')}
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-release"
              disabled={mode === 'upgrade'}
            />
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            {t('helm.namespace')}
            <Select
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
              className="w-full"
            >
              {(namespaces ?? ['default']).map((ns) => (
                <option key={ns} value={ns}>
                  {ns}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            {t('helm.chart')}
            <Input
              value={chart}
              onChange={(e) => setChart(e.target.value)}
              placeholder="bitnami/nginx"
            />
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            {t('helm.valuesYaml')}
            <div className="h-40 overflow-hidden rounded-md border border-line">
              <YamlEditor
                value={valuesYaml}
                readOnly={false}
                onEditorReady={(editor) => {
                  editor.onDidChangeModelContent(() => setValuesYaml(editor.getValue()))
                }}
              />
            </div>
          </div>
          {mutation.error && (
            <ErrorMessage message={(mutation.error as Error).message} />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={submit}
              disabled={mutation.isPending || !name.trim() || !chart.trim()}
            >
              {mutation.isPending
                ? t('helm.running')
                : mode === 'install'
                  ? t('helm.install')
                  : t('helm.upgrade')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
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

  const { data: namespaces } = useQuery({
    queryKey: ['namespaces'],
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
        <DialogTitle>{mode === 'install' ? 'Install helm release' : `Upgrade ${name}`}</DialogTitle>
        <DialogDescription>
          {mode === 'install'
            ? 'Install a new helm release into the cluster.'
            : 'Upgrade the release to a new chart version.'}
        </DialogDescription>
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            Release name
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-release"
              disabled={mode === 'upgrade'}
            />
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            Namespace
            <select
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
              className="h-8 rounded-md border border-line bg-panel px-2 text-xs text-ink"
            >
              {(namespaces ?? ['default']).map((ns) => (
                <option key={ns} value={ns}>
                  {ns}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            Chart (repo chart like bitnami/nginx or local path)
            <Input
              value={chart}
              onChange={(e) => setChart(e.target.value)}
              placeholder="bitnami/nginx"
            />
          </div>
          <div className="flex flex-col gap-1 text-xs text-ink-2">
            Values YAML (optional)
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
            <p className="text-xs text-error">{(mutation.error as Error).message}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={submit}
              disabled={mutation.isPending || !name.trim() || !chart.trim()}
            >
              {mutation.isPending ? 'Running...' : mode === 'install' ? 'Install' : 'Upgrade'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

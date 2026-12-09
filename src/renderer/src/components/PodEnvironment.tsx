import type { ResourceType } from '@shared/ipc'

import { useQuery } from '@tanstack/react-query'

import { Database, Eye, EyeOff, KeyRound } from 'lucide-react'

import { useMemo, useState } from 'react'

import {
  configMapValue,
  type EnvVar,
  envRefId,
  envRefs,
  podEnvContainers,
  secretValue,
} from '../lib/pod-env'

import { useT } from '../store/i18n'

import { useContextName, useUiStore } from '../store/ui'

import { Button } from './ui/button'

import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

type RefResult = { ok: true; obj: unknown } | { ok: false }

/** Icon button that opens the referenced ConfigMap/Secret in a detail tab. */
function RefLinkButton({
  kind,
  name,
  namespace,
}: {
  kind: 'configmaps' | 'secrets'
  name: string
  namespace: string
}) {
  const t = useT()
  const setSelectedResourceType = useUiStore((s) => s.setSelectedResourceType)
  const openResource = useUiStore((s) => s.openResource)
  const label =
    kind === 'configmaps' ? t('env.openConfigMap', { name }) : t('env.openSecret', { name })
  const Icon = kind === 'configmaps' ? Database : KeyRound
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          onClick={() => {
            setSelectedResourceType(kind as ResourceType)
            openResource({ namespace, name })
          }}
        >
          <Icon className="h-3 w-3" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** One env entry: name on the left, resolved value and source actions on the right. */
function EnvRow({
  containerName,
  env,
  namespace,
  refObjects,
  revealed,
  onToggleReveal,
}: {
  containerName: string
  env: EnvVar
  namespace: string
  refObjects: Record<string, RefResult> | undefined
  revealed: boolean
  onToggleReveal: () => void
}) {
  const t = useT()
  let value: React.ReactNode
  let source: React.ReactNode = null
  let link: React.ReactNode = null

  if (env.value !== undefined) {
    value = env.value
  } else if (env.configMapKeyRef) {
    const { name, key, optional } = env.configMapKeyRef
    const result = refObjects?.[`configmaps/${name}`]
    const resolved = result?.ok ? configMapValue(result.obj, key) : null
    value =
      result === undefined ? (
        '-'
      ) : !result.ok ? (
        <span className="text-ink-2">{t('env.unavailable')}</span>
      ) : resolved === null ? (
        <span className="text-ink-2">{t('env.missingKey')}</span>
      ) : (
        resolved
      )
    source = (
      <span className="text-ink-2">
        {t('env.fromConfigMap', { name, key })}
        {optional ? ` (${t('env.optional')})` : ''}
      </span>
    )
    link = <RefLinkButton kind="configmaps" name={name} namespace={namespace} />
  } else if (env.secretKeyRef) {
    const { name, key, optional } = env.secretKeyRef
    const result = refObjects?.[`secrets/${name}`]
    const resolved = result?.ok ? secretValue(result.obj, key) : null
    const canReveal = result?.ok === true && resolved !== null
    value = revealed && canReveal ? resolved : '********'
    source = (
      <span className="text-ink-2">
        {t('env.fromSecret', { name, key })}
        {optional ? ` (${t('env.optional')})` : ''}
      </span>
    )
    link = (
      <>
        {canReveal && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={revealed ? t('env.hideValue') : t('env.revealValue')}
                onClick={onToggleReveal}
              >
                {revealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{revealed ? t('env.hideValue') : t('env.revealValue')}</TooltipContent>
          </Tooltip>
        )}
        <RefLinkButton kind="secrets" name={name} namespace={namespace} />
      </>
    )
  } else if (env.fieldRef) {
    value = <span className="text-ink-2">{t('env.fromFieldRef', { path: env.fieldRef })}</span>
  } else if (env.resourceFieldRef) {
    value = (
      <span className="text-ink-2">{t('env.fromResourceFieldRef', { resource: env.resourceFieldRef })}</span>
    )
  } else {
    value = '-'
  }

  return (
    <div className="flex items-center gap-2 py-1.5">
      <dt className="w-40 shrink-0 truncate font-mono text-xs text-ink-2" title={env.name}>
        {env.name}
      </dt>
      <dd className="flex min-w-0 flex-1 items-center gap-1.5">
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs text-ink"
          title={typeof value === 'string' ? value : undefined}
        >
          {value}
        </span>
        {source}
        <span className="ml-auto flex shrink-0 items-center">{link}</span>
      </dd>
    </div>
  )
}

/**
 * Environment section of the pod overview: every container's env vars with
 * resolved values. ConfigMap-sourced values are shown directly, Secret-
 * sourced values are masked until the eye toggle reveals them; both offer a
 * button linking to the referenced resource.
 */
export function PodEnvironment({ pod, namespace }: { pod: unknown; namespace?: string }) {
  const t = useT()
  const contextName = useContextName()
  const containers = useMemo(() => podEnvContainers(pod), [pod])
  const refs = useMemo(() => envRefs(containers), [containers])
  const ns = namespace ?? 'default'

  // One fetch for all referenced ConfigMaps/Secrets of this pod.
  const { data: refObjects } = useQuery({
    queryKey: ['pod-env-refs', contextName, ns, refs.map(envRefId).sort().join('|')],
    queryFn: async (): Promise<Record<string, RefResult>> => {
      const entries = await Promise.all(
        refs.map(async (r) => {
          try {
            const obj = await window.k8sorganizer.getResource({
              resourceType: r.kind as ResourceType,
              namespace: ns,
              name: r.name,
            })
            return [envRefId(r), { ok: true, obj }] as const
          } catch {
            return [envRefId(r), { ok: false }] as const
          }
        }),
      )
      return Object.fromEntries(entries)
    },
    enabled: refs.length > 0,
  })

  // Which secret-sourced values are currently revealed, per container/name.
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const toggleRevealed = (id: string) =>
    setRevealed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  if (containers.length === 0) return null

  return (
    <section className="rounded-xl border border-line bg-app p-4">
      <h4 className="pb-3 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
        {t('env.title')}
      </h4>
      <div className="flex flex-col gap-4">
        {containers.map((c) => (
          <div key={`${c.isInit ? 'init' : 'app'}:${c.name}`}>
            <p className="pb-1 text-xs font-medium text-ink">
              {c.name}
              {c.isInit && <span className="ml-2 text-ink-2">({t('env.initContainer')})</span>}
            </p>
            <dl>
              {c.env.map((e) => (
                <EnvRow
                  key={e.name}
                  containerName={c.name}
                  env={e}
                  namespace={ns}
                  refObjects={refObjects}
                  revealed={revealed.has(`${c.name}/${e.name}`)}
                  onToggleReveal={() => toggleRevealed(`${c.name}/${e.name}`)}
                />
              ))}
              {c.envFrom.map((f, i) => {
                const cm = f.configMapRef
                const sec = f.secretRef
                return (
                  <div key={i} className="flex items-center gap-2 py-1.5">
                    <dt className="w-40 shrink-0 truncate font-mono text-xs text-ink-2">
                      {f.prefix ? `${f.prefix}*` : 'envFrom'}
                    </dt>
                    <dd className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-xs text-ink-2">
                        {cm
                          ? t('env.envFromConfigMap', { name: cm.name })
                          : sec
                            ? t('env.envFromSecret', { name: sec.name })
                            : '-'}
                        {f.prefix ? ` · ${t('env.prefix', { prefix: f.prefix })}` : ''}
                      </span>
                      <span className="ml-auto flex shrink-0 items-center">
                        {cm && <RefLinkButton kind="configmaps" name={cm.name} namespace={ns} />}
                        {sec && <RefLinkButton kind="secrets" name={sec.name} namespace={ns} />}
                      </span>
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        ))}
      </div>
    </section>
  )
}

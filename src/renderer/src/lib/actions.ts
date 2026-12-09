import type { ResourcePatch, ResourceRef, ResourceType } from '@shared/ipc'
import { stringify as stringifyYaml } from 'yaml'
import { DEPLOYMENT_REVISION_KEY, MIRROR_POD_KEY, POD_TEMPLATE_HASH_KEY } from './k8s/constants'
import type { K8sObject } from './k8s/types'

/**
 * Actions beyond edit and delete, per resource kind, the way kubectl offers
 * them (rollout restart/undo/pause/resume, scale, create job --from,
 * cordon/uncordon/drain, evict). Patch builders are pure; runAction
 * performs an action through the main process.
 */
export type ActionId =
  | 'restart'
  | 'scale'
  | 'pause'
  | 'resume'
  | 'rollback'
  | 'trigger'
  | 'suspend'
  | 'unsuspend'
  | 'cordon'
  | 'uncordon'
  | 'drain'
  | 'evict'

export interface ActionDef {
  id: ActionId
  types: readonly string[]
  /** Asks for confirmation first (disruptive or hard to undo). */
  confirm: boolean
  /** Shown in red; implies confirm. */
  danger?: boolean
  /** Asks for a replica count. */
  replicas?: boolean
  /** False when the action makes no sense for this object's current state. */
  available?: (item: K8sObject) => boolean
}

const spec = (item: K8sObject): Record<string, unknown> =>
  (item.spec ?? {}) as Record<string, unknown>

export const ACTIONS: readonly ActionDef[] = [
  { id: 'restart', types: ['deployments', 'statefulsets', 'daemonsets'], confirm: true },
  {
    id: 'scale',
    types: ['deployments', 'statefulsets', 'replicasets', 'replicationcontrollers'],
    confirm: false,
    replicas: true,
  },
  {
    id: 'pause',
    types: ['deployments'],
    confirm: false,
    available: (i) => spec(i).paused !== true,
  },
  {
    id: 'resume',
    types: ['deployments'],
    confirm: false,
    available: (i) => spec(i).paused === true,
  },
  { id: 'rollback', types: ['deployments'], confirm: true },
  { id: 'trigger', types: ['cronjobs'], confirm: false },
  {
    id: 'suspend',
    types: ['cronjobs', 'jobs'],
    confirm: false,
    available: (i) => spec(i).suspend !== true,
  },
  {
    id: 'unsuspend',
    types: ['cronjobs', 'jobs'],
    confirm: false,
    available: (i) => spec(i).suspend === true,
  },
  {
    id: 'cordon',
    types: ['nodes'],
    confirm: false,
    available: (i) => spec(i).unschedulable !== true,
  },
  {
    id: 'uncordon',
    types: ['nodes'],
    confirm: false,
    available: (i) => spec(i).unschedulable === true,
  },
  { id: 'drain', types: ['nodes'], confirm: true, danger: true },
  { id: 'evict', types: ['pods'], confirm: true, danger: true },
]

/**
 * Actions for a resource type. With items, only those available for at
 * least one of them (e.g. "Resume" only when something is paused).
 */
export function actionsFor(resourceType: string, items?: readonly K8sObject[]): ActionDef[] {
  return ACTIONS.filter(
    (a) =>
      a.types.includes(resourceType) &&
      (!items || !a.available || items.some((item) => a.available?.(item))),
  )
}

// --- patch builders -------------------------------------------------------

/** kubectl rollout restart: a changed pod template annotation rolls all pods. */
export const restartPatch = (now: Date) => ({
  spec: {
    template: {
      metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': now.toISOString() } },
    },
  },
})

export const scalePatch = (replicas: number) => ({ spec: { replicas } })
export const pausePatch = (paused: boolean) => ({ spec: { paused } })
export const suspendPatch = (suspend: boolean) => ({ spec: { suspend } })
export const cordonPatch = (unschedulable: boolean) => ({ spec: { unschedulable } })

interface Owned {
  metadata?: {
    uid?: string
    annotations?: Record<string, string>
    ownerReferences?: { uid?: string; kind?: string }[]
  }
  spec?: { template?: { metadata?: { labels?: Record<string, string> } } }
}

const revisionOf = (o: Owned): number =>
  Number(o.metadata?.annotations?.[DEPLOYMENT_REVISION_KEY] ?? Number.NaN)

/**
 * kubectl rollout undo: the pod template of the deployment's ReplicaSet with
 * the highest revision below the current one, without the pod-template-hash
 * label the ReplicaSet controller adds. Null when there is no older revision.
 */
export function previousTemplate(deployment: Owned, replicaSets: readonly Owned[]): unknown {
  const uid = deployment.metadata?.uid
  const current = revisionOf(deployment)
  const older = replicaSets
    .filter((rs) => rs.metadata?.ownerReferences?.some((o) => o.uid === uid))
    .filter((rs) => !Number.isNaN(revisionOf(rs)) && revisionOf(rs) < current)
    .sort((a, b) => revisionOf(b) - revisionOf(a))[0]
  const template = older?.spec?.template
  if (!template) return null
  const { [POD_TEMPLATE_HASH_KEY]: _, ...labels } = template.metadata?.labels ?? {}
  return { ...template, metadata: { ...template.metadata, labels } }
}

interface CronJobLike {
  metadata?: { name?: string; namespace?: string; uid?: string }
  spec?: {
    jobTemplate?: {
      metadata?: { labels?: Record<string, string>; annotations?: Record<string, string> }
      spec?: unknown
    }
  }
}

/** kubectl create job --from=cronjob/x: a Job from the CronJob's template, owned by it. */
export function jobFromCronJob(cron: CronJobLike, now: Date): Record<string, unknown> {
  const name = cron.metadata?.name ?? 'cronjob'
  const stamp = Math.floor(now.getTime() / 1000).toString(36)
  const template = cron.spec?.jobTemplate ?? {}
  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: {
      // Names are limited to 63 characters.
      name: `${name.slice(0, 63 - stamp.length - 8)}-manual-${stamp}`,
      namespace: cron.metadata?.namespace,
      labels: template.metadata?.labels,
      annotations: {
        ...template.metadata?.annotations,
        'cronjob.kubernetes.io/instantiate': 'manual',
      },
      ownerReferences: [
        {
          apiVersion: 'batch/v1',
          kind: 'CronJob',
          name,
          uid: cron.metadata?.uid,
          controller: true,
          blockOwnerDeletion: true,
        },
      ],
    },
    spec: template.spec,
  }
}

interface PodLike {
  metadata?: {
    name?: string
    namespace?: string
    annotations?: Record<string, string>
    ownerReferences?: { kind?: string }[]
  }
  spec?: { nodeName?: string }
}

/**
 * Pods kubectl drain would evict from a node: everything except DaemonSet
 * pods (they would be recreated on the same node) and static mirror pods
 * (managed by the kubelet, not the API).
 */
export function podsToDrain<P extends PodLike>(nodeName: string, pods: readonly P[]): P[] {
  return pods.filter(
    (p) =>
      p.spec?.nodeName === nodeName &&
      !p.metadata?.ownerReferences?.some((o) => o.kind === 'DaemonSet') &&
      !p.metadata?.annotations?.[MIRROR_POD_KEY],
  )
}

// --- execution --------------------------------------------------------------

export interface ActionOptions {
  replicas?: number
  now?: Date
}

const refOf = (resourceType: string, item: K8sObject): ResourceRef => ({
  resourceType: resourceType as ResourceType,
  namespace: item.metadata?.namespace || undefined,
  name: item.metadata?.name ?? '',
})

/** Performs an action on one object; rejects with a readable message on failure. */
export async function runAction(
  id: ActionId,
  resourceType: string,
  item: K8sObject,
  options: ActionOptions = {},
  api = window.k8sorganizer,
): Promise<void> {
  const ref = refOf(resourceType, item)
  const now = options.now ?? new Date()
  const merge = (patch: unknown) =>
    api.patchResource({ ref, patchType: 'merge', patch } satisfies ResourcePatch)
  switch (id) {
    case 'restart':
      await merge(restartPatch(now))
      return
    case 'scale': {
      const replicas = options.replicas
      if (replicas === undefined || !Number.isInteger(replicas) || replicas < 0) {
        throw new Error('Replicas must be a whole number of 0 or more')
      }
      await merge(scalePatch(replicas))
      return
    }
    case 'pause':
    case 'resume':
      await merge(pausePatch(id === 'pause'))
      return
    case 'suspend':
    case 'unsuspend':
      await merge(suspendPatch(id === 'suspend'))
      return
    case 'cordon':
    case 'uncordon':
      await merge(cordonPatch(id === 'cordon'))
      return
    case 'rollback': {
      const deployment = (await api.getResource(ref)) as Owned
      const replicaSets = (await api.listResources({
        resourceType: 'replicasets',
        namespace: ref.namespace,
      })) as Owned[]
      const template = previousTemplate(deployment, replicaSets)
      if (!template) throw new Error(`${ref.name} has no previous revision to roll back to`)
      await api.patchResource({
        ref,
        patchType: 'json',
        patch: [{ op: 'replace', path: '/spec/template', value: template }],
      })
      return
    }
    case 'trigger': {
      const cron = (await api.getResource(ref)) as CronJobLike
      await api.createYaml(stringifyYaml(jobFromCronJob(cron, now)))
      return
    }
    case 'evict':
      await api.evictPod({ namespace: ref.namespace ?? 'default', name: ref.name })
      return
    case 'drain': {
      await merge(cordonPatch(true))
      const pods = podsToDrain(
        ref.name,
        (await api.listResources({ resourceType: 'pods' })) as PodLike[],
      )
      const failed: string[] = []
      for (const pod of pods) {
        const namespace = pod.metadata?.namespace ?? 'default'
        const name = pod.metadata?.name ?? ''
        try {
          await api.evictPod({ namespace, name })
        } catch (err) {
          failed.push(`${namespace}/${name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      if (failed.length > 0) {
        throw new Error(
          `Cordoned, but ${failed.length} of ${pods.length} pods could not be evicted:\n${failed.join('\n')}`,
        )
      }
      return
    }
  }
}

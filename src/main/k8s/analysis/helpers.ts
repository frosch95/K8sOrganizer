import type { AnalysisFinding, ResourceType } from '@shared/ipc'

interface Meta {
  name: string
  namespace?: string
  labels: Record<string, string>
  annotations: Record<string, string>
  type?: string
}

export const asObject = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}

/** Coerces a map of unknown values into a string map (non-string values are dropped). */
const stringMapOf = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [k, val] of Object.entries(asObject(v))) {
    if (typeof val === 'string') out[k] = val
  }
  return out
}

export const metaOf = (v: unknown): Meta => {
  const o = asObject(v)
  const meta = asObject(o.metadata)
  return {
    name: typeof meta.name === 'string' ? meta.name : '',
    namespace: typeof meta.namespace === 'string' ? meta.namespace : undefined,
    labels: stringMapOf(meta.labels),
    annotations: stringMapOf(meta.annotations),
    type: typeof o.type === 'string' ? o.type : undefined,
  }
}

export const specOf = (v: unknown): Record<string, unknown> => asObject(asObject(v).spec)

export const statusOf = (v: unknown): Record<string, unknown> => asObject(asObject(v).status)

export const ref = (resourceType: ResourceType, meta: Meta): AnalysisFinding['ref'] => ({
  resourceType,
  namespace: meta.namespace,
  name: meta.name,
})

/** All containers of a pod spec: regular, init and ephemeral. */
export const allContainersOf = (pod: unknown): Record<string, unknown>[] => {
  const spec = specOf(pod)
  return [
    ...(Array.isArray(spec.containers) ? spec.containers : []),
    ...(Array.isArray(spec.initContainers) ? spec.initContainers : []),
    ...(Array.isArray(spec.ephemeralContainers) ? spec.ephemeralContainers : []),
  ].map(asObject)
}

/** Container statuses of a pod status: regular and init. */
export const containerStatusesOf = (pod: unknown): Record<string, unknown>[] => {
  const status = statusOf(pod)
  return [
    ...(Array.isArray(status.containerStatuses) ? status.containerStatuses : []),
    ...(Array.isArray(status.initContainerStatuses) ? status.initContainerStatuses : []),
  ].map(asObject)
}

/** Container image of every container in the pod spec. */
export const containerImagesOf = (pod: unknown): string[] =>
  allContainersOf(pod)
    .map((c) => (typeof c.image === 'string' ? c.image : ''))
    .filter(Boolean)

/** Waiting reason of the first container currently waiting, if any. */
export const waitingReasonOf = (pod: unknown): string | undefined => {
  for (const cs of containerStatusesOf(pod)) {
    const waiting = asObject(asObject(cs.state).waiting)
    if (typeof waiting.reason === 'string' && waiting.reason) return waiting.reason
  }
  return undefined
}

/** Pod template of a workload (spec.template). */
export const templateOf = (workload: unknown): Record<string, unknown> =>
  asObject(specOf(workload).template)

/** Labels of a workload's pod template, as a string map. */
export const templateLabelsOf = (workload: unknown): Record<string, string> =>
  stringMapOf(asObject(asObject(templateOf(workload).metadata).labels))

/** Status conditions of an object as plain records. */
const conditionsOf = (v: unknown): Record<string, unknown>[] => {
  const raw = statusOf(v).conditions
  return Array.isArray(raw) ? raw.map(asObject) : []
}

/** The condition of the given type, if present. */
export const conditionOf = (v: unknown, type: string): Record<string, unknown> | undefined =>
  conditionsOf(v).find((c) => c.type === type)

export const numberOr = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback

/** Epoch milliseconds of an API timestamp. Date objects and ISO strings are accepted. */
export const timeMs = (v: unknown): number | undefined => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.getTime()
  if (typeof v === 'string' && v) {
    const ms = Date.parse(v)
    return Number.isNaN(ms) ? undefined : ms
  }
  return undefined
}

/** Pods that are still running or about to run (not Succeeded/Failed). */
export const isActivePod = (pod: unknown): boolean => {
  const phase = statusOf(pod).phase
  return phase !== 'Succeeded' && phase !== 'Failed'
}

/** Whether a NetworkPolicy restricts ingress (policyTypes defaults to Ingress). */
export const restrictsIngress = (policy: unknown): boolean => {
  const types = specOf(policy).policyTypes
  return !Array.isArray(types) || types.length === 0 || types.includes('Ingress')
}

/** Whether a Role/ClusterRole grants every verb on every resource. */
export const grantsEverything = (role: unknown): boolean => {
  const rules = asObject(role).rules
  return (
    Array.isArray(rules) &&
    rules.some((rule) => {
      const r = asObject(rule)
      const verbs = Array.isArray(r.verbs) ? r.verbs : []
      const resources = Array.isArray(r.resources) ? r.resources : []
      return verbs.includes('*') && resources.includes('*')
    })
  )
}

/** Whether every selector entry matches the pod's labels (an empty selector matches nothing). */
export function selectorMatches(labels: Record<string, string>, selector: unknown): boolean {
  if (!selector || typeof selector !== 'object' || Array.isArray(selector)) return false
  const entries = Object.entries(selector as Record<string, unknown>)
  if (entries.length === 0) return false
  return entries.every(([k, v]) => typeof v === 'string' && labels[k] === v)
}

/** Whether a label set satisfies all parts of a Kubernetes LabelSelector. */
export function labelSelectorCovers(selector: unknown, labels: Record<string, string>): boolean {
  const sel = asObject(selector)
  const matchLabels = asObject(sel.matchLabels)
  for (const [k, v] of Object.entries(matchLabels)) {
    if (typeof v === 'string' && labels[k] !== v) return false
  }
  const exprs = Array.isArray(sel.matchExpressions) ? sel.matchExpressions : []
  for (const e of exprs) {
    const expr = asObject(e)
    const key = typeof expr.key === 'string' ? expr.key : ''
    const op = typeof expr.operator === 'string' ? expr.operator : ''
    const values = Array.isArray(expr.values)
      ? expr.values.filter((v) => typeof v === 'string')
      : []
    const exists = Object.hasOwn(labels, key)
    switch (op) {
      case 'In':
        if (!exists || !values.includes(labels[key])) return false
        break
      case 'NotIn':
        if (exists && values.includes(labels[key])) return false
        break
      case 'Exists':
        if (!exists) return false
        break
      case 'DoesNotExist':
        if (exists) return false
        break
      default:
        return false
    }
  }
  return true
}

/** Invalid operators are reported in findings instead of being silently ignored. */
export function unsupportedLabelSelectorOperators(selector: unknown): string[] {
  const expressions = asObject(selector).matchExpressions
  if (!Array.isArray(expressions)) return []
  const supported = new Set(['In', 'NotIn', 'Exists', 'DoesNotExist'])
  return expressions
    .map((expression) => asObject(expression).operator)
    .filter(
      (operator): operator is string => typeof operator === 'string' && !supported.has(operator),
    )
}

/** "namespace/claim" keys of every PVC mounted by any pod. */
export function podPvcReferences(pods: unknown[]): Set<string> {
  const used = new Set<string>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const volumes = Array.isArray(spec.volumes) ? spec.volumes : []
    for (const v of volumes) {
      const claim = asObject(asObject(v).persistentVolumeClaim)
      if (typeof claim.claimName === 'string' && claim.claimName) {
        used.add(`${meta.namespace}/${claim.claimName}`)
      }
    }
  }
  return used
}

/** "namespace/name" keys of every ConfigMap/Secret referenced by any pod. */
export function podConfigReferences(pods: unknown[]): {
  configMaps: Set<string>
  secrets: Set<string>
} {
  const configMaps = new Set<string>()
  const secrets = new Set<string>()
  const addRefs = (namespace: string | undefined, volume: Record<string, unknown>) => {
    const cm = asObject(volume.configMap)
    if (typeof cm.name === 'string' && namespace) configMaps.add(`${namespace}/${cm.name}`)
    const sec = asObject(volume.secret)
    if (typeof sec.secretName === 'string' && namespace)
      secrets.add(`${namespace}/${sec.secretName}`)
    const projected = asObject(volume.projected)
    const sources = Array.isArray(projected.sources) ? projected.sources : []
    for (const source of sources) {
      const s = asObject(source)
      const pcm = asObject(s.configMap)
      if (typeof pcm.name === 'string' && namespace) configMaps.add(`${namespace}/${pcm.name}`)
      const psec = asObject(s.secret)
      if (typeof psec.name === 'string' && namespace) secrets.add(`${namespace}/${psec.name}`)
    }
  }
  const addContainerRefs = (namespace: string | undefined, container: Record<string, unknown>) => {
    const envFrom = Array.isArray(container.envFrom) ? container.envFrom : []
    for (const e of envFrom) {
      const eo = asObject(e)
      const cmRef = asObject(eo.configMapRef)
      if (typeof cmRef.name === 'string' && namespace) configMaps.add(`${namespace}/${cmRef.name}`)
      const secRef = asObject(eo.secretRef)
      if (typeof secRef.name === 'string' && namespace) secrets.add(`${namespace}/${secRef.name}`)
    }
    const env = Array.isArray(container.env) ? container.env : []
    for (const e of env) {
      const valueFrom = asObject(asObject(e).valueFrom)
      const cmKey = asObject(valueFrom.configMapKeyRef)
      if (typeof cmKey.name === 'string' && namespace) configMaps.add(`${namespace}/${cmKey.name}`)
      const secKey = asObject(valueFrom.secretKeyRef)
      if (typeof secKey.name === 'string' && namespace) secrets.add(`${namespace}/${secKey.name}`)
    }
  }
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const imagePullSecrets = Array.isArray(spec.imagePullSecrets) ? spec.imagePullSecrets : []
    for (const imagePullSecret of imagePullSecrets) {
      const name = asObject(imagePullSecret).name
      if (typeof name === 'string') secrets.add(`${meta.namespace}/${name}`)
    }
    const volumes = Array.isArray(spec.volumes) ? spec.volumes : []
    for (const v of volumes) addRefs(meta.namespace, asObject(v))
    const containers = [
      ...(Array.isArray(spec.containers) ? spec.containers : []),
      ...(Array.isArray(spec.initContainers) ? spec.initContainers : []),
      ...(Array.isArray(spec.ephemeralContainers) ? spec.ephemeralContainers : []),
    ]
    for (const c of containers) addContainerRefs(meta.namespace, asObject(c))
  }
  return { configMaps, secrets }
}

const QUANTITY_SUFFIXES: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
}

/**
 * Parses a Kubernetes resource quantity ("500m", "1.5", "128Mi", "2G",
 * "1e3") into a plain number. Returns undefined for anything unparsable.
 */
export function parseQuantity(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(value.trim())
  if (!match) return undefined
  const factor = QUANTITY_SUFFIXES[match[2]]
  if (factor === undefined) return undefined
  return Number(match[1]) * factor
}

/** Control-plane namespaces that are managed by the cluster itself. */
export const SYSTEM_NAMESPACES = new Set(['kube-system', 'kube-public', 'kube-node-lease'])

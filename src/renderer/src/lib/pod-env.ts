import { base64Decode } from './secret'

/**
 * Extraction and resolution of a pod's environment variables for the detail
 * view: fixed `value` entries, and `valueFrom` references to ConfigMaps,
 * Secrets, fieldRefs and resourceFieldRefs, plus `envFrom` bulk imports.
 */

export interface EnvVarRef {
  kind: 'configmaps' | 'secrets'
  name: string
  key: string
  optional?: boolean
}

export interface EnvVar {
  name: string
  /** Fixed literal value. */
  value?: string
  configMapKeyRef?: EnvVarRef
  secretKeyRef?: EnvVarRef
  /** fieldRef fieldPath, e.g. 'metadata.name'. */
  fieldRef?: string
  /** resourceFieldRef resource, e.g. 'limits.cpu'. */
  resourceFieldRef?: string
  /** resourceFieldRef divisor, e.g. '1000' for milli-units. */
  resourceDivisor?: string
}

export interface EnvFrom {
  prefix?: string
  configMapRef?: { name: string; optional?: boolean }
  secretRef?: { name: string; optional?: boolean }
}

export interface PodEnvContainer {
  name: string
  isInit: boolean
  env: EnvVar[]
  envFrom: EnvFrom[]
  /** Raw resource quantities of the container, for resourceFieldRef resolution. */
  resources?: { limits?: Record<string, string>; requests?: Record<string, string> }
}

interface RawEnvVar {
  name?: string
  value?: string
  valueFrom?: {
    configMapKeyRef?: { name?: string; key?: string; optional?: boolean }
    secretKeyRef?: { name?: string; key?: string; optional?: boolean }
    fieldRef?: { fieldPath?: string }
    resourceFieldRef?: { resource?: string; divisor?: string }
  }
}

interface RawEnvFrom {
  prefix?: string
  configMapRef?: { name?: string; optional?: boolean }
  secretRef?: { name?: string; optional?: boolean }
}

interface RawContainer {
  name?: string
  env?: RawEnvVar[]
  envFrom?: RawEnvFrom[]
  resources?: { limits?: Record<string, string>; requests?: Record<string, string> }
}

const toEnvVar = (raw: RawEnvVar): EnvVar | null => {
  if (!raw.name) return null
  const ref = (
    r: { name?: string; key?: string; optional?: boolean } | undefined,
    kind: EnvVarRef['kind'],
  ): EnvVarRef | undefined =>
    r?.name && r?.key ? { kind, name: r.name, key: r.key, optional: r.optional } : undefined
  return {
    name: raw.name,
    value: raw.value,
    configMapKeyRef: ref(raw.valueFrom?.configMapKeyRef, 'configmaps'),
    secretKeyRef: ref(raw.valueFrom?.secretKeyRef, 'secrets'),
    fieldRef: raw.valueFrom?.fieldRef?.fieldPath,
    resourceFieldRef: raw.valueFrom?.resourceFieldRef?.resource,
    resourceDivisor: raw.valueFrom?.resourceFieldRef?.divisor,
  }
}

/** Containers (regular first, then init) with their env and envFrom lists. */
export function podEnvContainers(pod: unknown): PodEnvContainer[] {
  const spec = (pod as { spec?: { containers?: RawContainer[]; initContainers?: RawContainer[] } })
    .spec ?? {}
  const build = (c: RawContainer, isInit: boolean): PodEnvContainer => ({
    name: c.name ?? '',
    isInit,
    env: (c.env ?? []).map(toEnvVar).filter((e): e is EnvVar => e !== null),
    envFrom: (c.envFrom ?? []).map((e) => ({
      prefix: e.prefix,
      configMapRef: e.configMapRef?.name
        ? { name: e.configMapRef.name, optional: e.configMapRef.optional }
        : undefined,
      secretRef: e.secretRef?.name
        ? { name: e.secretRef.name, optional: e.secretRef.optional }
        : undefined,
    })),
    resources: c.resources,
  })
  return [
    ...(spec.containers ?? []).map((c) => build(c, false)),
    ...(spec.initContainers ?? []).map((c) => build(c, true)),
  ].filter((c) => c.env.length > 0 || c.envFrom.length > 0)
}

/** The ConfigMap/Secret a valueFrom reference points at, if any. */
export function envVarRef(env: EnvVar): EnvVarRef | null {
  return env.configMapKeyRef ?? env.secretKeyRef ?? null
}

/** All unique ConfigMap/Secret references of the given containers. */
export function envRefs(containers: PodEnvContainer[]): EnvVarRef[] {
  const seen = new Map<string, EnvVarRef>()
  const add = (r: EnvVarRef | null) => {
    if (r) seen.set(`${r.kind}/${r.name}`, r)
  }
  for (const c of containers) {
    for (const e of c.env) add(envVarRef(e))
    for (const f of c.envFrom) {
      if (f.configMapRef) add({ kind: 'configmaps', name: f.configMapRef.name, key: '' })
      if (f.secretRef) add({ kind: 'secrets', name: f.secretRef.name, key: '' })
    }
  }
  return [...seen.values()]
}

/** Stable id for a reference, used as query-key and map key. */
export const envRefId = (r: EnvVarRef): string => `${r.kind}/${r.name}`

/**
 * Value of `key` in a ConfigMap. `binaryData` values are base64 and decoded.
 * Returns null when the key is absent.
 */
export function configMapValue(cm: unknown, key: string): string | null {
  const data = (cm as { data?: Record<string, string>; binaryData?: Record<string, string> }) ?? {}
  if (data.data && key in data.data) return data.data[key]
  if (data.binaryData && key in data.binaryData) return base64Decode(data.binaryData[key])
  return null
}

/**
 * Decoded value of `key` in a Secret's `data` map (base64, UTF-8 safe).
 * Returns null when the key is absent or not valid base64.
 */
export function secretValue(secret: unknown, key: string): string | null {
  const data = (secret as { data?: Record<string, string> })?.data ?? {}
  if (!(key in data)) return null
  return base64Decode(data[key])
}

/** Splits a fieldRef path like `metadata.labels['app']` into lookup segments. */
function fieldPathSegments(fieldPath: string): string[] {
  const segments: string[] = []
  const re = /([^.[\]]+)|\[\s*'([^']*)'\s*\]|\[\s*"([^"]*)"\s*\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(fieldPath)) !== null) {
    segments.push(m[1] ?? m[2] ?? m[3])
  }
  return segments
}

/**
 * Resolves a fieldRef path (e.g. 'metadata.name', "metadata.labels['app']",
 * 'status.podIP') against the pod object. Returns null when any segment is
 * missing; objects/arrays are JSON-stringified.
 */
export function resolveFieldRef(pod: unknown, fieldPath: string): string | null {
  let cur: unknown = pod
  for (const seg of fieldPathSegments(fieldPath)) {
    if (cur === null || typeof cur !== 'object') return null
    cur = (cur as Record<string, unknown>)[seg]
  }
  if (cur === undefined || cur === null) return null
  if (typeof cur === 'object') return JSON.stringify(cur)
  return String(cur)
}

const QUANTITY_RE = /^([+-]?\d+(?:\.\d+)?)(m|Ki|Mi|Gi|Ti|Pi|k|M|G|T|P)?$/
const SUFFIX_MULTIPLIER: Record<string, number> = {
  m: 1e-3,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
}

/** Parses a Kubernetes quantity ('100m', '128Mi', '2') into base units; null when unparsable. */
function parseQuantity(q: string): number | null {
  const m = QUANTITY_RE.exec(q.trim())
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  return n * (SUFFIX_MULTIPLIER[m[2] ?? ''] ?? 1)
}

/** Formats base units back into a compact quantity string ('100m', '2', '128Mi'). */
function formatQuantity(n: number): string {
  if (Number.isInteger(n)) return String(n)
  const milli = n * 1000
  if (Number.isInteger(milli)) return `${milli}m`
  return String(Math.round(n * 1e6) / 1e6)
}

/**
 * Resolves a resourceFieldRef ('limits.cpu', 'requests.memory') against a
 * container's resources, applying the optional divisor (e.g. '1000' turns
 * '100m' into '0.1' → shown as '100m/1000'). Returns null when the resource
 * is not set; unparsable quantities are returned raw.
 */
export function resolveResourceFieldRef(
  resources: PodEnvContainer['resources'],
  resource: string,
  divisor?: string,
): string | null {
  const [group, ...rest] = resource.split('.')
  const name = rest.join('.')
  const raw = group === 'limits' ? resources?.limits?.[name] : resources?.requests?.[name]
  if (raw === undefined) return null
  const parsed = parseQuantity(raw)
  const div = divisor !== undefined ? Number(divisor) : NaN
  if (parsed === null || !Number.isFinite(div) || div === 0) return raw
  return formatQuantity(parsed / div)
}

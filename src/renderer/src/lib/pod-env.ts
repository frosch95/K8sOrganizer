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
  fieldRef?: string
  resourceFieldRef?: string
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

import type { K8sObject } from './types'

/**
 * Render a value for display. Empty becomes the fallback; `Date` (the
 * @kubernetes/client-node deserializer turns date-time fields into real Date
 * objects) becomes ISO; objects become JSON. One definition replaces the two
 * previously diverging `str` helpers in columns.tsx and overview.ts.
 */
export const str = (v: unknown, fallback = '-'): string => {
  if (v === undefined || v === null || v === '') return fallback
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v) ?? String(v)
  return String(v)
}

export const nameOf = (i: K8sObject): string => i.metadata?.name ?? ''
export const nsOf = (i: K8sObject): string => i.metadata?.namespace ?? '-'

/** Milliseconds since creation, for age sorting (oldest = smallest). */
export const tsOf = (i: K8sObject): number =>
  i.metadata?.creationTimestamp ? new Date(i.metadata.creationTimestamp).getTime() : 0

/** Extract the first number in a string for numeric-ish sorting ("3/5" -> 3). */
export const numOf = (s: string): number => {
  const m = s.match(/-?\d+(\.\d+)?/)
  return m ? Number.parseFloat(m[0]) : Number.NEGATIVE_INFINITY
}

/** Service ports or, for pods, the ports of all containers, as compact text. */
export function portsOf(item: K8sObject): string {
  const spec = (item.spec ?? {}) as {
    ports?: { port?: number; targetPort?: number | string; protocol?: string }[]
    containers?: { ports?: { containerPort?: number; protocol?: string }[] }[]
  }
  if (Array.isArray(spec.ports)) {
    return (
      spec.ports
        .map((p) => {
          const proto = p.protocol ?? 'TCP'
          const tp = p.targetPort !== undefined ? `:${p.targetPort}` : ''
          return `${p.port ?? ''}/${proto}${tp}`
        })
        .join(',') || '-'
    )
  }
  if (Array.isArray(spec.containers)) {
    const all = spec.containers.flatMap((c) => c.ports ?? [])
    return all.map((p) => `${p.containerPort ?? ''}/${p.protocol ?? 'TCP'}`).join(',') || '-'
  }
  return '-'
}

export function nodeAddresses(item: K8sObject, type: string): string {
  const addrs =
    (item.status as { addresses?: { type?: string; address?: string }[] } | undefined)?.addresses ??
    []
  const found = addrs.find((a) => a.type === type)?.address
  return found ?? '-'
}

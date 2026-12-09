import { formatCrKey } from '@shared/cr'

/** Metadata of one installed CRD, used to render custom resources in the sidebar. */
export interface CrdEntry {
  /** Dynamic resource key cr:<group>/<version>/<plural>. */
  key: string
  group: string
  version: string
  plural: string
  kind: string
  scope: string
}

/** Maps raw CRD objects into their navigation metadata. */
export function crdEntriesOf(items: unknown[]): CrdEntry[] {
  return (items as Record<string, unknown>[]).map((crd) => {
    const spec = (crd.spec ?? {}) as {
      group?: string
      names?: { kind?: string; plural?: string }
      scope?: string
      versions?: { name?: string; storage?: boolean; served?: boolean }[]
    }
    const version = spec.versions?.find((v) => v.storage)?.name ?? spec.versions?.[0]?.name ?? 'v1'
    const group = spec.group ?? ''
    const plural = spec.names?.plural ?? ''
    return {
      key: formatCrKey(group, version, plural),
      group,
      version,
      plural,
      kind: spec.names?.kind ?? plural,
      scope: spec.scope ?? 'Namespaced',
    }
  })
}

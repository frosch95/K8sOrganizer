/**
 * API discovery: which resources a group/version serves, with their plural
 * name, kind and scope. Every authenticated user may read discovery, unlike
 * CustomResourceDefinitions, which need cluster-wide permissions.
 */

/** The fields of a discovery entry (V1APIResource) that the app needs. */
export interface ApiResourceInfo {
  /** Plural name, e.g. "keycloaks"; subresources look like "keycloaks/status". */
  name: string
  kind: string
  namespaced: boolean
}

/**
 * The resource with the given kind (case-insensitive) or plural name.
 * Subresources such as "pods/log" share their parent's kind and are skipped.
 */
export function findApiResource(
  resources: readonly ApiResourceInfo[],
  by: { kind: string } | { plural: string },
): ApiResourceInfo | undefined {
  const top = resources.filter((r) => !r.name.includes('/'))
  if ('plural' in by) return top.find((r) => r.name === by.plural)
  const kind = by.kind.toLowerCase()
  return top.find((r) => r.kind.toLowerCase() === kind)
}

/** Splits an apiVersion ("apps/v1", "v1") into group ("" for core) and version. */
export function splitApiVersion(apiVersion: string): { group: string; version: string } {
  const slash = apiVersion.indexOf('/')
  return slash === -1
    ? { group: '', version: apiVersion }
    : { group: apiVersion.slice(0, slash), version: apiVersion.slice(slash + 1) }
}

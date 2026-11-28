/**
 * Custom resources are addressed by a dynamic key `cr:<group>/<version>/<plural>`
 * (e.g. `cr:example.com/v1/myresources`), cast to ResourceType at the boundary.
 */

export interface CrKey {
  group: string
  version: string
  plural: string
}

export const CR_PREFIX = 'cr:'

export function formatCrKey(group: string, version: string, plural: string): string {
  return `${CR_PREFIX}${group}/${version}/${plural}`
}

export function isCrKey(resourceType: string): boolean {
  return resourceType.startsWith(CR_PREFIX)
}

export function parseCrKey(resourceType: string): CrKey {
  const rest = resourceType.slice(CR_PREFIX.length)
  const [group, version, plural] = rest.split('/')
  if (!group || !version || !plural) {
    throw new Error(`Invalid custom resource key: ${resourceType}`)
  }
  return { group, version, plural }
}

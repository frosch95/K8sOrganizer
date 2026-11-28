export interface FilterableResource {
  metadata?: { name?: string; namespace?: string }
}

/**
 * Client-side filtering of a watched resource snapshot.
 * `search` matches a case-insensitive substring of the resource name,
 * `namespace` matches the exact namespace (empty string = all namespaces).
 */
export function filterResources<T extends FilterableResource>(
  items: T[],
  search: string,
  namespace: string,
): T[] {
  const q = search.trim().toLowerCase()
  return items.filter((item) => {
    if (q && !(item.metadata?.name ?? '').toLowerCase().includes(q)) return false
    if (namespace && item.metadata?.namespace !== namespace) return false
    return true
  })
}

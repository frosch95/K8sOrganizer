export interface FilterableResource {
  metadata?: { name?: string; namespace?: string }
}

/**
 * Client-side filtering of a watched resource snapshot.
 * `search` matches a case-insensitive substring of the resource name,
 * `namespaces` matches the exact namespace (empty list = all namespaces).
 */
export function filterResources<T extends FilterableResource>(
  items: T[],
  search: string,
  namespaces: readonly string[],
): T[] {
  const q = search.trim().toLowerCase()
  return items.filter((item) => {
    if (q && !(item.metadata?.name ?? '').toLowerCase().includes(q)) return false
    if (namespaces.length > 0 && !namespaces.includes(item.metadata?.namespace ?? '')) return false
    return true
  })
}

export interface FilterableResource {
  metadata?: { name?: string; namespace?: string }
}

/**
 * Client-side filtering by name and namespace.
 * `search` matches a case-insensitive substring of the name,
 * `namespaces` matches the exact namespace (empty list = all namespaces).
 */
export function filterByNameAndNamespace<T>(
  items: T[],
  search: string,
  namespaces: readonly string[],
  nameOf: (item: T) => string,
  namespaceOf: (item: T) => string,
): T[] {
  const q = search.trim().toLowerCase()
  return items.filter((item) => {
    if (q && !nameOf(item).toLowerCase().includes(q)) return false
    if (namespaces.length > 0 && !namespaces.includes(namespaceOf(item))) return false
    return true
  })
}

/** filterByNameAndNamespace for a watched resource snapshot. */
export function filterResources<T extends FilterableResource>(
  items: T[],
  search: string,
  namespaces: readonly string[],
): T[] {
  return filterByNameAndNamespace(
    items,
    search,
    namespaces,
    (item) => item.metadata?.name ?? '',
    (item) => item.metadata?.namespace ?? '',
  )
}

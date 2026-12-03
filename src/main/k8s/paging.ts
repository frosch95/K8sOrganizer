/** A complete list plus the resourceVersion of the snapshot it represents. */
export interface ListResult<T = unknown> {
  items: T[]
  resourceVersion?: string
}

/** One page of a Kubernetes list response (typed clients and raw JSON alike). */
export interface ListPage<T> {
  items?: T[]
  metadata?: { _continue?: string; continue?: string; resourceVersion?: string }
}

export interface PageParams {
  limit: number
  _continue?: string
}

/** Same page size kubectl uses. */
export const PAGE_SIZE = 500

/**
 * Fetches a list in pages of `pageSize` via limit/continue. Large clusters
 * otherwise return one multi-MB response per list, which is slow to
 * transfer and parse and has been seen arriving truncated. All pages of a
 * paginated list share the resourceVersion of the first one.
 */
export async function listAllPages<T>(
  fetchPage: (params: PageParams) => Promise<ListPage<T>>,
  pageSize = PAGE_SIZE,
): Promise<ListResult<T>> {
  const items: T[] = []
  let resourceVersion: string | undefined
  let token: string | undefined
  do {
    const page = await fetchPage(
      token ? { limit: pageSize, _continue: token } : { limit: pageSize },
    )
    for (const item of page.items ?? []) items.push(item)
    resourceVersion ??= page.metadata?.resourceVersion
    // Typed clients map "continue" to "_continue"; raw JSON keeps "continue".
    token = page.metadata?._continue || page.metadata?.continue || undefined
  } while (token)
  return { items, resourceVersion }
}

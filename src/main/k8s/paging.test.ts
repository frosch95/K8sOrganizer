import { describe, expect, it, vi } from 'vitest'

import { listAllPages, type PageParams } from './paging'

describe('listAllPages', () => {
  it('follows continue tokens and concatenates the items', async () => {
    const pages: Record<string, { items: number[]; metadata: Record<string, string> }> = {
      first: { items: [1, 2], metadata: { _continue: 'p2', resourceVersion: '100' } },
      p2: { items: [3, 4], metadata: { _continue: 'p3', resourceVersion: '100' } },
      p3: { items: [5], metadata: { resourceVersion: '100' } },
    }
    const fetchPage = vi.fn(async (p: PageParams) => pages[p._continue ?? 'first'])

    const result = await listAllPages(fetchPage, 2)

    expect(result).toEqual({ items: [1, 2, 3, 4, 5], resourceVersion: '100' })
    expect(fetchPage.mock.calls.map(([p]) => p)).toEqual([
      { limit: 2 },
      { limit: 2, _continue: 'p2' },
      { limit: 2, _continue: 'p3' },
    ])
  })

  it('accepts the raw JSON "continue" field and an empty token as end', async () => {
    const fetchPage = vi.fn(async (p: PageParams) =>
      p._continue
        ? { items: ['b'], metadata: { continue: '' } }
        : { items: ['a'], metadata: { continue: 'next', resourceVersion: '7' } },
    )
    expect(await listAllPages(fetchPage)).toEqual({ items: ['a', 'b'], resourceVersion: '7' })
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('handles a response without items', async () => {
    expect(await listAllPages(async () => ({ metadata: {} }))).toEqual({
      items: [],
      resourceVersion: undefined,
    })
  })
})

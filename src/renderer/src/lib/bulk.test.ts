import { describe, expect, it, vi } from 'vitest'

import { runSequentially } from './bulk'

describe('runSequentially', () => {
  it('runs every item in order, collects failures and keeps going after one', async () => {
    const order: string[] = []
    const onProgress = vi.fn()
    const summary = await runSequentially(
      ['a', 'b', 'c'],
      async (item) => {
        order.push(item)
        if (item === 'b') throw new Error('helm uninstall failed: release: not found')
      },
      (item) => `ns/${item}`,
      onProgress,
    )
    expect(order).toEqual(['a', 'b', 'c'])
    expect(summary).toEqual({
      ok: 2,
      failed: 1,
      failures: [{ key: 'ns/b', message: 'helm uninstall failed: release: not found', item: 'b' }],
    })
    expect(onProgress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ])
  })

  it('reports non-Error rejections as text', async () => {
    const summary = await runSequentially([1], () => Promise.reject('boom'), String)
    expect(summary.failures[0].message).toBe('boom')
  })
})

import { describe, expect, it, vi } from 'vitest'

import { runSequentially, useBulkStore } from './bulk'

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

describe('useBulkStore', () => {
  it('keeps the bulk status per view and clears only the dismissed view', () => {
    const { update, clear } = useBulkStore.getState()
    update('ctx|pods', (prev) => ({ ...prev, result: { ok: 2, failed: 1 } }))
    update('ctx|deployments', (prev) => ({ ...prev, result: { ok: 3, failed: 0 } }))

    expect(useBulkStore.getState().views['ctx|pods'].result).toEqual({ ok: 2, failed: 1 })
    expect(useBulkStore.getState().views['ctx|deployments'].result).toEqual({ ok: 3, failed: 0 })
    expect(useBulkStore.getState().views['ctx|services']).toBeUndefined()

    clear('ctx|pods')
    expect(useBulkStore.getState().views['ctx|pods']).toBeUndefined()
    expect(useBulkStore.getState().views['ctx|deployments'].result).toEqual({ ok: 3, failed: 0 })
  })

  it('starts a view from an empty status', () => {
    useBulkStore.getState().update('ctx|helm-releases', (prev) => {
      expect(prev).toEqual({ running: false, progress: null, result: null, failures: [] })
      return { ...prev, running: true }
    })
    expect(useBulkStore.getState().views['ctx|helm-releases'].running).toBe(true)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { coalesce } from './coalesce'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

describe('coalesce', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('collapses a burst of triggers into a single run', async () => {
    const task = vi.fn(async () => {})
    const trigger = coalesce(task, 100)
    for (let i = 0; i < 1000; i++) trigger()
    await vi.advanceTimersByTimeAsync(100)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('never runs the task concurrently and re-runs once after triggers during a run', async () => {
    const runs: ReturnType<typeof deferred>[] = []
    let active = 0
    let maxActive = 0
    const task = vi.fn(async () => {
      active++
      maxActive = Math.max(maxActive, active)
      const d = deferred()
      runs.push(d)
      await d.promise
      active--
    })
    const trigger = coalesce(task, 50)

    trigger()
    await vi.advanceTimersByTimeAsync(50)
    expect(task).toHaveBeenCalledTimes(1)

    // Many events arrive while the first run is still in flight.
    for (let i = 0; i < 50; i++) trigger()
    await vi.advanceTimersByTimeAsync(500)
    expect(task).toHaveBeenCalledTimes(1)

    runs[0].resolve()
    await vi.advanceTimersByTimeAsync(50)
    expect(task).toHaveBeenCalledTimes(2)

    runs[1].resolve()
    await vi.advanceTimersByTimeAsync(500)
    expect(task).toHaveBeenCalledTimes(2)
    expect(maxActive).toBe(1)
  })

  it('keeps working after the task rejects', async () => {
    const task = vi.fn(async () => {
      throw new Error('boom')
    })
    const trigger = coalesce(task, 10)
    trigger()
    await vi.advanceTimersByTimeAsync(10)
    trigger()
    await vi.advanceTimersByTimeAsync(10)
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('does not run after cancel', async () => {
    const task = vi.fn(async () => {})
    const trigger = coalesce(task, 10)
    trigger()
    trigger.cancel()
    await vi.advanceTimersByTimeAsync(100)
    expect(task).not.toHaveBeenCalled()
  })
})

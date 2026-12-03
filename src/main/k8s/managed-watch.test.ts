import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { startManagedWatch, type WatchFn } from './managed-watch'
import type { ListResult } from './paging'

interface FakeConnection {
  params: Record<string, unknown>
  controller: AbortController
  emit: (phase: string, obj?: unknown) => void
  /** Simulates the server closing an established stream (Watch aborts first, then calls done). */
  end: (err?: unknown) => void
  /** Completes the connection attempt successfully. */
  establish: () => void
  /** Fails the connection attempt like Watch#watch does (done(err), then resolve). */
  fail: (err: unknown) => void
}

function fakeWatch() {
  const connections: FakeConnection[] = []
  const watch = vi.fn<WatchFn>((_path, params, callback, done) => {
    const controller = new AbortController()
    return new Promise<AbortController>((resolve) => {
      connections.push({
        params,
        controller,
        emit: (phase, obj = { metadata: {} }) => callback(phase, obj),
        end: (err) => {
          controller.abort()
          done(err ?? null)
        },
        establish: () => resolve(controller),
        fail: (err) => {
          controller.abort()
          done(err)
          resolve(controller)
        },
      })
    })
  })
  return { watch, connections }
}

/** A list function returning increasing resourceVersions: "1", "2", ... */
function versionedList(items: string[] = []) {
  let rv = 0
  return vi.fn(async (): Promise<ListResult<string>> => ({ items, resourceVersion: String(++rv) }))
}

const tick = () => vi.advanceTimersByTimeAsync(0)

describe('startManagedWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('lists first, delivers the snapshot, then watches from its resourceVersion with bookmarks', async () => {
    const { watch, connections } = fakeWatch()
    const list = versionedList(['a'])
    const onSnapshot = vi.fn()
    startManagedWatch({ watch, path: '/p', list, onSnapshot, label: 't' })
    await tick()

    expect(list).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledWith(['a'])
    expect(watch).toHaveBeenCalledTimes(1)
    expect(connections[0].params).toEqual({
      resourceVersion: '1',
      allowWatchBookmarks: true,
      timeoutSeconds: 300,
    })
  })

  it('coalesces a burst of change events into one re-list and ignores bookmarks', async () => {
    const { watch, connections } = fakeWatch()
    const list = versionedList()
    startManagedWatch({ watch, path: '/p', list, onSnapshot: vi.fn(), label: 't' })
    await tick()
    connections[0].establish()

    connections[0].emit('BOOKMARK', { metadata: { resourceVersion: '5' } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(list).toHaveBeenCalledTimes(1)

    for (let i = 0; i < 500; i++) connections[0].emit('MODIFIED')
    await vi.advanceTimersByTimeAsync(300)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('resumes from the last seen resourceVersion after the server ends the stream, without re-listing', async () => {
    const { watch, connections } = fakeWatch()
    const list = versionedList()
    startManagedWatch({ watch, path: '/p', list, onSnapshot: vi.fn(), label: 't' })
    await tick()
    connections[0].establish()
    await tick()
    connections[0].emit('BOOKMARK', { metadata: { resourceVersion: '42' } })

    connections[0].end()
    await vi.advanceTimersByTimeAsync(2000)
    expect(watch).toHaveBeenCalledTimes(2)
    expect(connections[1].params.resourceVersion).toBe('42')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('resumes quietly after an inactivity timeout but warns on other stream errors', async () => {
    const { watch, connections } = fakeWatch()
    startManagedWatch({ watch, path: '/p', list: versionedList(), onSnapshot: vi.fn(), label: 't' })
    await tick()
    connections[0].establish()
    await tick()

    connections[0].end(new DOMException('aborted due to timeout', 'TimeoutError'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(watch).toHaveBeenCalledTimes(2)
    expect(console.warn).not.toHaveBeenCalled()

    connections[1].establish()
    await tick()
    connections[1].end(new Error('ECONNRESET'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(watch).toHaveBeenCalledTimes(3)
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('re-lists and restarts the watch on 410 Gone', async () => {
    const { watch, connections } = fakeWatch()
    const list = versionedList()
    startManagedWatch({ watch, path: '/p', list, onSnapshot: vi.fn(), label: 't' })
    await tick()
    connections[0].establish()
    await tick()

    connections[0].emit('ERROR', { kind: 'Status', code: 410, reason: 'Expired' })
    await tick()
    expect(connections[0].controller.signal.aborted).toBe(true)
    expect(list).toHaveBeenCalledTimes(2)
    expect(watch).toHaveBeenCalledTimes(2)
    expect(connections[1].params.resourceVersion).toBe('2')

    // The superseded stream closing must not cause another reconnect.
    connections[0].end()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(watch).toHaveBeenCalledTimes(2)
  })

  it('aborts a connection that completes after stop() and never lists again', async () => {
    const { watch, connections } = fakeWatch()
    const list = versionedList()
    const handle = startManagedWatch({ watch, path: '/p', list, onSnapshot: vi.fn(), label: 't' })
    await tick()

    handle.stop()
    connections[0].establish()
    await tick()
    expect(connections[0].controller.signal.aborted).toBe(true)

    connections[0].emit('MODIFIED')
    connections[0].end()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(list).toHaveBeenCalledTimes(1)
    expect(watch).toHaveBeenCalledTimes(1)
  })

  it('does not deliver a snapshot whose list finished after stop()', async () => {
    const { watch } = fakeWatch()
    let release!: (v: ListResult<string>) => void
    const list = vi.fn(() => new Promise<ListResult<string>>((r) => (release = r)))
    const onSnapshot = vi.fn()
    const handle = startManagedWatch({ watch, path: '/p', list, onSnapshot, label: 't' })

    handle.stop()
    release({ items: ['late'], resourceVersion: '1' })
    await tick()
    expect(onSnapshot).not.toHaveBeenCalled()
    expect(watch).not.toHaveBeenCalled()
  })

  it('never lets an older, slower list overwrite a newer snapshot', async () => {
    const { watch, connections } = fakeWatch()
    const releases: ((v: ListResult<string>) => void)[] = []
    let calls = 0
    const list = vi.fn(() => {
      calls++
      if (calls === 1) return Promise.resolve({ items: ['initial'], resourceVersion: '1' })
      return new Promise<ListResult<string>>((r) => releases.push(r))
    })
    const onSnapshot = vi.fn()
    startManagedWatch({ watch, path: '/p', list, onSnapshot, label: 't' })
    await tick()
    connections[0].establish()
    await tick()

    // Re-list #2 (event-driven) starts, then a 410 starts re-list #3.
    connections[0].emit('MODIFIED')
    await vi.advanceTimersByTimeAsync(300)
    connections[0].emit('ERROR', { code: 410 })
    await tick()
    expect(releases).toHaveLength(2)

    releases[1]({ items: ['newer'], resourceVersion: '3' })
    await tick()
    releases[0]({ items: ['older'], resourceVersion: '2' })
    await tick()
    expect(onSnapshot.mock.calls.map(([items]) => items)).toEqual([['initial'], ['newer']])
  })

  it('backs off exponentially while connecting keeps failing', async () => {
    const { watch, connections } = fakeWatch()
    startManagedWatch({ watch, path: '/p', list: versionedList(), onSnapshot: vi.fn(), label: 't' })
    await tick()

    connections[0].fail(new Error('Forbidden'))
    await vi.advanceTimersByTimeAsync(1999)
    expect(watch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(watch).toHaveBeenCalledTimes(2)

    connections[1].fail(new Error('Forbidden'))
    await vi.advanceTimersByTimeAsync(3999)
    expect(watch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(watch).toHaveBeenCalledTimes(3)
  })

  it('retries the initial list with backoff when it fails', async () => {
    const { watch } = fakeWatch()
    const list = vi
      .fn<() => Promise<ListResult<string>>>()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue({ items: [], resourceVersion: '9' })
    startManagedWatch({ watch, path: '/p', list, onSnapshot: vi.fn(), label: 't' })
    await tick()
    expect(watch).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(2000)
    expect(list).toHaveBeenCalledTimes(2)
    expect(watch).toHaveBeenCalledTimes(1)
  })
})

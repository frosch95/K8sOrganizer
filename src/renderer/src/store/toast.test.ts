import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from './toast'

describe('useToastStore', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('push adds a toast with the given variant', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('abc-123')
    useToastStore.getState().push('hello', 'error')

    expect(useToastStore.getState().toasts).toEqual([{ id: 'abc-123', message: 'hello', variant: 'error' }])
  })

  it('push defaults the variant to info', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('id')
    useToastStore.getState().push('hello')

    expect(useToastStore.getState().toasts[0].variant).toBe('info')
  })

  it('auto-dismisses a toast after the timeout', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('id')
    useToastStore.getState().push('hello')
    expect(useToastStore.getState().toasts).toHaveLength(1)

    vi.advanceTimersByTime(2600)
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('dismiss removes only the matching toast', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValueOnce('a').mockReturnValueOnce('b')
    useToastStore.getState().push('first')
    useToastStore.getState().push('second')

    useToastStore.getState().dismiss('a')

    expect(useToastStore.getState().toasts.map((t) => t.id)).toEqual(['b'])
  })
})

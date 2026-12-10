import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from './toast'

const ID_A = '00000000-0000-4000-8000-000000000001'
const ID_B = '00000000-0000-4000-8000-000000000002'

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
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(ID_A)
    useToastStore.getState().push('hello', 'error')

    expect(useToastStore.getState().toasts).toEqual([
      { id: ID_A, message: 'hello', variant: 'error' },
    ])
  })

  it('push defaults the variant to info', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(ID_A)
    useToastStore.getState().push('hello')

    expect(useToastStore.getState().toasts[0].variant).toBe('info')
  })

  it('auto-dismisses a toast after the timeout', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(ID_A)
    useToastStore.getState().push('hello')
    expect(useToastStore.getState().toasts).toHaveLength(1)

    vi.advanceTimersByTime(2600)
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('dismiss removes only the matching toast', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValueOnce(ID_A).mockReturnValueOnce(ID_B)
    useToastStore.getState().push('first')
    useToastStore.getState().push('second')

    useToastStore.getState().dismiss(ID_A)

    expect(useToastStore.getState().toasts.map((t) => t.id)).toEqual([ID_B])
  })
})

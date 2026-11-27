import { describe, expect, it } from 'vitest'
import { IpcChannel, IpcEvent } from './ipc'

describe('IPC contract', () => {
  it('channel names are namespaced under k8s:', () => {
    for (const channel of Object.values(IpcChannel)) {
      expect(channel.startsWith('k8s:')).toBe(true)
    }
  })

  it('event names are unique and namespaced', () => {
    const events = Object.values(IpcEvent)
    expect(new Set(events).size).toBe(events.length)
    for (const event of events) {
      expect(event.startsWith('k8s:')).toBe(true)
    }
  })
})

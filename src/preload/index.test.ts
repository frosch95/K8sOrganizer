import { IpcChannel, IpcEvent } from '@shared/ipc'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  exposed: {} as Record<string, unknown>,
  invoke: vi.fn(),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}))

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, api: unknown) => {
      mocks.exposed[key] = api
    },
  },
  ipcRenderer: {
    invoke: mocks.invoke,
    send: mocks.send,
    on: mocks.on,
    removeListener: mocks.removeListener,
  },
}))

import './index'

type Api = Record<string, (...args: unknown[]) => unknown>

const api = () => mocks.exposed.k8sorganizer as Api

beforeEach(() => {
  mocks.invoke.mockReset()
  mocks.send.mockReset()
  mocks.on.mockReset()
  mocks.removeListener.mockReset()
})

describe('preload api', () => {
  it('exposes the api on window.k8sorganizer', () => {
    expect(mocks.exposed.k8sorganizer).toBeDefined()
  })

  it('maps request methods to their ipc channels', () => {
    api().listResources({ resourceType: 'pods' })
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.ListResources, { resourceType: 'pods' })

    api().connect('ctx')
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.Connect, 'ctx')

    api().listNamespaces()
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.ListNamespaces)

    api().applyYaml('apiVersion: v1\n')
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.ApplyYaml, 'apiVersion: v1\n')

    api().deleteResource({ resourceType: 'pods', name: 'web' })
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.DeleteResource, {
      resourceType: 'pods',
      name: 'web',
    })
  })

  it('maps kubeconfig methods to their ipc channels', () => {
    api().listKubeConfigFiles()
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.ListKubeConfigFiles)

    api().listKubeConfigEntries('/home/user/.kube/config')
    expect(mocks.invoke).toHaveBeenCalledWith(
      IpcChannel.ListKubeConfigEntries,
      '/home/user/.kube/config',
    )

    const saveArgs = { file: '/home/user/.kube/config', kind: 'context', name: 'dev' } as const
    api().saveKubeConfigEntry(saveArgs)
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.SaveKubeConfigEntry, saveArgs)

    const deleteArgs = { file: '/home/user/.kube/config', kind: 'cluster', name: 'dev' } as const
    api().deleteKubeConfigEntry(deleteArgs)
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.DeleteKubeConfigEntry, deleteArgs)

    const defaultArgs = { file: '/home/user/.kube/config', contextName: 'dev' }
    api().setDefaultKubeContext(defaultArgs)
    expect(mocks.invoke).toHaveBeenCalledWith(IpcChannel.SetDefaultKubeContext, defaultArgs)
  })

  it('subscribes to kubeconfig changes and returns an unsubscribe function', () => {
    const cb = vi.fn()
    const off = api().onKubeConfigChanged(cb) as () => void

    expect(mocks.on).toHaveBeenCalledWith(IpcEvent.KubeConfigChanged, expect.any(Function))

    const [, listener] = mocks.on.mock.calls.find(
      ([channel]) => channel === IpcEvent.KubeConfigChanged,
    ) as [string, (_event: unknown, payload: unknown) => void]
    const payload = { file: '/home/user/.kube/config', content: { currentContext: 'dev' } }
    listener({}, payload)
    expect(cb).toHaveBeenCalledWith(payload)

    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(
      IpcEvent.KubeConfigChanged,
      expect.any(Function),
    )
  })

  it('maps watch methods to fire-and-forget sends', () => {
    api().startWatch({ resourceType: 'pods' })
    expect(mocks.send).toHaveBeenCalledWith(IpcChannel.WatchStart, { resourceType: 'pods' })
    expect(mocks.invoke).not.toHaveBeenCalled()

    api().stopWatch()
    expect(mocks.send).toHaveBeenCalledWith(IpcChannel.WatchStop)
  })

  it('subscribes to events and returns an unsubscribe function', () => {
    const cb = vi.fn()
    const off = api().onConnectionChanged(cb) as () => void

    expect(mocks.on).toHaveBeenCalledWith(IpcEvent.ConnectionChanged, expect.any(Function))

    off()
    expect(mocks.removeListener).toHaveBeenCalledWith(
      IpcEvent.ConnectionChanged,
      expect.any(Function),
    )
  })

  it('forwards a subscribed event payload to the callback', () => {
    const cb = vi.fn()
    api().onResourcesChanged(cb)

    const [, listener] = mocks.on.mock.calls.find(
      ([channel]) => channel === IpcEvent.ResourcesChanged,
    ) as [string, (_event: unknown, payload: unknown) => void]
    listener({}, { resourceType: 'pods', items: [] })

    expect(cb).toHaveBeenCalledWith({ resourceType: 'pods', items: [] })
  })
})

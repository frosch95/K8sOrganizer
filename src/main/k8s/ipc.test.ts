import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { K8sClientManager } from './client'
import { registerK8sIpc } from './ipc'

// Capture both handle() and on() registrations so tests can invoke handlers
// the same way Electron would, without a real ipcMain.
const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  onHandlers: new Map<string, (...args: unknown[]) => void>(),
  send: vi.fn(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      mocks.handlers.set(channel, handler),
    on: (channel: string, handler: (...args: unknown[]) => void) =>
      mocks.onHandlers.set(channel, handler),
  },
}))
vi.mock('./safe-send', () => ({ sendToWindow: mocks.send }))

afterEach(() => {
  mocks.handlers.clear()
  mocks.onHandlers.clear()
  mocks.send.mockReset()
})

/** A manager double with every method registerK8sIpc wires up. */
function fakeManager() {
  let connectionCallback: ((info: unknown) => void) | undefined
  let forwardsCallback: ((forwards: unknown) => void) | undefined
  const helm = {
    listReleases: vi.fn(async () => []),
    releaseDetail: vi.fn(async () => ({})),
    install: vi.fn(async () => ({})),
    upgrade: vi.fn(async () => ({})),
    uninstall: vi.fn(async () => ({})),
    startWatch: vi.fn(),
    stopWatch: vi.fn(),
  }
  const manager = {
    loadKubeConfig: vi.fn(),
    listContexts: vi.fn(() => [{ name: 'ctx', cluster: 'c', user: 'u', current: true }]),
    connect: vi.fn(async (name: string) => ({ contextName: name, server: 'https://127.0.0.1', version: 'v1' })),
    disconnect: vi.fn(),
    getConnection: vi.fn(() => null),
    listNamespaces: vi.fn(async () => ['default']),
    countNamespaceContents: vi.fn(async () => []),
    listNamespaceStats: vi.fn(async () => ({})),
    listResources: vi.fn(async () => []),
    listCrdsForNavigation: vi.fn(async () => []),
    getResource: vi.fn(async () => ({})),
    listEvents: vi.fn(async () => []),
    deleteResource: vi.fn(async () => undefined),
    patchResource: vi.fn(async () => undefined),
    evictPod: vi.fn(async () => undefined),
    applyYaml: vi.fn(async () => undefined),
    createYaml: vi.fn(async () => undefined),
    startLogs: vi.fn(async () => undefined),
    stopLogs: vi.fn(),
    startExec: vi.fn(async () => undefined),
    stopExec: vi.fn(),
    writeExec: vi.fn(),
    resizeExec: vi.fn(),
    startPortForward: vi.fn(),
    listPortForwards: vi.fn(() => []),
    stopPortForward: vi.fn(),
    helmManager: vi.fn(() => helm),
    startWatch: vi.fn(),
    stopAllWatches: vi.fn(),
    onConnection: vi.fn((cb: (info: unknown) => void) => {
      connectionCallback = cb
    }),
    onPortForwards: vi.fn((cb: (forwards: unknown) => void) => {
      forwardsCallback = cb
    }),
  }
  return {
    manager,
    helm,
    triggerConnection: (info: unknown) => connectionCallback?.(info),
    triggerForwards: (forwards: unknown) => forwardsCallback?.(forwards),
  }
}

const path = () => join(tmpdir(), `k8sorganizer-ipc-test-${Math.random()}.json`)

function register(manager: ReturnType<typeof fakeManager>['manager']) {
  registerK8sIpc(manager as unknown as K8sClientManager, () => null, path())
}

describe('registerK8sIpc', () => {
  it('maps API errors to readable messages in the handle wrapper', async () => {
    const { manager } = fakeManager()
    manager.listResources.mockRejectedValue(
      Object.assign(new Error('x'), { code: 403, body: '{"reason":"Forbidden","message":"pods is forbidden"}' }),
    )
    register(manager)

    const handler = mocks.handlers.get(IpcChannel.ListResources)
    await expect(handler?.({}, { resourceType: 'pods' })).rejects.toThrow('403 Forbidden: pods is forbidden')
  })

  it('passes non-API errors through unchanged', async () => {
    const { manager } = fakeManager()
    manager.getResource.mockRejectedValue(new Error('boom'))
    register(manager)

    const handler = mocks.handlers.get(IpcChannel.GetResource)
    await expect(handler?.({}, { resourceType: 'pods', name: 'web' })).rejects.toThrow('boom')
  })

  it('wires the list, read, delete, patch and apply channels to the manager', async () => {
    const { manager } = fakeManager()
    register(manager)

    await mocks.handlers.get(IpcChannel.ListResources)?.({}, { resourceType: 'pods', namespace: 'shop' })
    expect(manager.listResources).toHaveBeenCalledWith({ resourceType: 'pods', namespace: 'shop' })

    await mocks.handlers.get(IpcChannel.GetResource)?.({}, { resourceType: 'pods', namespace: 'shop', name: 'web' })
    expect(manager.getResource).toHaveBeenCalledWith({ resourceType: 'pods', namespace: 'shop', name: 'web' })

    await mocks.handlers.get(IpcChannel.DeleteResource)?.({}, { resourceType: 'pods', namespace: 'shop', name: 'web' })
    expect(manager.deleteResource).toHaveBeenCalledWith({ resourceType: 'pods', namespace: 'shop', name: 'web' })

    const patch = { ref: { resourceType: 'pods', namespace: 'shop', name: 'web' }, patchType: 'merge', patch: { spec: {} } }
    await mocks.handlers.get(IpcChannel.PatchResource)?.({}, patch)
    expect(manager.patchResource).toHaveBeenCalledWith(patch)

    await mocks.handlers.get(IpcChannel.ApplyYaml)?.({}, 'apiVersion: v1\nkind: ConfigMap\n')
    expect(manager.applyYaml).toHaveBeenCalledWith('apiVersion: v1\nkind: ConfigMap\n')

    await mocks.handlers.get(IpcChannel.EvictPod)?.({}, { namespace: 'shop', name: 'web' })
    expect(manager.evictPod).toHaveBeenCalledWith('shop', 'web')

    await mocks.handlers.get(IpcChannel.CreateYaml)?.({}, 'apiVersion: v1\nkind: ConfigMap\n')
    expect(manager.createYaml).toHaveBeenCalledWith('apiVersion: v1\nkind: ConfigMap\n')
  })

  it('wires the connection and helm channels', async () => {
    const { manager, helm } = fakeManager()
    register(manager)

    await mocks.handlers.get(IpcChannel.Connect)?.({}, 'ctx')
    expect(manager.connect).toHaveBeenCalledWith('ctx')

    await mocks.handlers.get(IpcChannel.ListNamespaces)?.({})
    expect(manager.listNamespaces).toHaveBeenCalled()

    await mocks.handlers.get(IpcChannel.ListHelmReleases)?.({}, 'shop')
    expect(helm.listReleases).toHaveBeenCalledWith('shop')

    await mocks.handlers.get(IpcChannel.HelmUninstall)?.({}, { name: 'web', namespace: 'shop' })
    expect(helm.uninstall).toHaveBeenCalledWith('web', 'shop')
  })

  it('forwards connection and port-forward changes to the renderer', () => {
    const { manager, triggerConnection, triggerForwards } = fakeManager()
    register(manager)

    triggerConnection({ contextName: 'ctx', server: 'https://127.0.0.1' })
    expect(mocks.send).toHaveBeenCalledWith(null, IpcEvent.ConnectionChanged, {
      contextName: 'ctx',
      server: 'https://127.0.0.1',
    })

    const forwards = [{ streamId: 'f', context: 'ctx', namespace: 'n', pod: 'p', containerPort: 80, localPort: 8080 }]
    triggerForwards(forwards)
    expect(mocks.send).toHaveBeenCalledWith(null, IpcEvent.PortForwardsChanged, forwards)
  })

  it('registers watch channels as fire-and-forget handlers', () => {
    const { manager } = fakeManager()
    register(manager)

    mocks.onHandlers.get(IpcChannel.WatchStart)?.({}, { resourceType: 'pods', namespace: 'shop' })
    expect(manager.startWatch).toHaveBeenCalledWith(
      { resourceType: 'pods', namespace: 'shop' },
      expect.any(Function),
    )

    mocks.onHandlers.get(IpcChannel.WatchStop)?.({})
    expect(manager.stopAllWatches).toHaveBeenCalled()
  })

  it('registers the analysis channels', () => {
    const { manager } = fakeManager()
    register(manager)

    expect(mocks.handlers.get(IpcChannel.RunAnalysis)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.ListAnalysisRuns)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.GetAnalysisRun)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.DeleteAnalysisRun)).toBeDefined()
  })
})

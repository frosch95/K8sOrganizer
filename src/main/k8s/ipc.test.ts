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

// KubeConfigStore double: every method is a vi.fn() with a stub content result.
const storeMocks = vi.hoisted(() => {
  const content = {
    currentContext: 'ctx-a',
    contexts: [{ name: 'ctx-a', cluster: 'c', user: 'u' }],
    clusters: [{ name: 'c', server: 'https://c' }],
    users: [{ name: 'u' }],
  }
  return {
    content,
    listFiles: vi.fn(() => ['/tmp/kubeconfig']),
    readFile: vi.fn(() => content),
    saveEntry: vi.fn(() => content),
    deleteEntry: vi.fn(() => content),
    setDefault: vi.fn(() => content),
  }
})

vi.mock('./kubeconfig-store', () => ({
  KubeConfigStore: class {
    listFiles = storeMocks.listFiles
    readFile = storeMocks.readFile
    saveEntry = storeMocks.saveEntry
    deleteEntry = storeMocks.deleteEntry
    setDefault = storeMocks.setDefault
  },
}))

afterEach(() => {
  mocks.handlers.clear()
  mocks.onHandlers.clear()
  mocks.send.mockReset()
  storeMocks.listFiles.mockClear()
  storeMocks.readFile.mockClear()
  storeMocks.saveEntry.mockClear()
  storeMocks.deleteEntry.mockClear()
  storeMocks.setDefault.mockClear()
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
    connect: vi.fn(async (name: string) => ({
      contextName: name,
      server: 'https://127.0.0.1',
      version: 'v1',
    })),
    disconnect: vi.fn(),
    getConnection: vi.fn((): { contextName: string; server: string } | null => null),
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
      Object.assign(new Error('x'), {
        code: 403,
        body: '{"reason":"Forbidden","message":"pods is forbidden"}',
      }),
    )
    register(manager)

    const handler = mocks.handlers.get(IpcChannel.ListResources)
    await expect(handler?.({}, { resourceType: 'pods' })).rejects.toThrow(
      '403 Forbidden: pods is forbidden',
    )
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

    await mocks.handlers.get(IpcChannel.ListResources)?.(
      {},
      { resourceType: 'pods', namespace: 'shop' },
    )
    expect(manager.listResources).toHaveBeenCalledWith({ resourceType: 'pods', namespace: 'shop' })

    await mocks.handlers.get(IpcChannel.GetResource)?.(
      {},
      { resourceType: 'pods', namespace: 'shop', name: 'web' },
    )
    expect(manager.getResource).toHaveBeenCalledWith({
      resourceType: 'pods',
      namespace: 'shop',
      name: 'web',
    })

    await mocks.handlers.get(IpcChannel.DeleteResource)?.(
      {},
      { resourceType: 'pods', namespace: 'shop', name: 'web' },
    )
    expect(manager.deleteResource).toHaveBeenCalledWith({
      resourceType: 'pods',
      namespace: 'shop',
      name: 'web',
    })

    const patch = {
      ref: { resourceType: 'pods', namespace: 'shop', name: 'web' },
      patchType: 'merge',
      patch: { spec: {} },
    }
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

    const forwards = [
      {
        streamId: 'f',
        context: 'ctx',
        namespace: 'n',
        pod: 'p',
        containerPort: 80,
        localPort: 8080,
      },
    ]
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

describe('kubeconfig administration channels', () => {
  const file = '/tmp/kubeconfig'

  it('registers the five kubeconfig channels and delegates to the store', async () => {
    const { manager } = fakeManager()
    register(manager)

    expect(mocks.handlers.get(IpcChannel.ListKubeConfigFiles)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.ListKubeConfigEntries)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.SaveKubeConfigEntry)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.DeleteKubeConfigEntry)).toBeDefined()
    expect(mocks.handlers.get(IpcChannel.SetDefaultKubeContext)).toBeDefined()

    const files = await mocks.handlers.get(IpcChannel.ListKubeConfigFiles)?.({})
    expect(storeMocks.listFiles).toHaveBeenCalled()
    expect(files).toEqual(['/tmp/kubeconfig'])

    const listed = await mocks.handlers.get(IpcChannel.ListKubeConfigEntries)?.({}, file)
    expect(storeMocks.readFile).toHaveBeenCalledWith(file)
    expect(listed).toEqual(storeMocks.content)

    const saveArgs = { file, kind: 'cluster' as const, yaml: 'apiVersion: v1\nkind: Cluster\n' }
    const saved = await mocks.handlers.get(IpcChannel.SaveKubeConfigEntry)?.({}, saveArgs)
    expect(storeMocks.saveEntry).toHaveBeenCalledWith(saveArgs)
    expect(saved).toEqual(storeMocks.content)

    const delArgs = { file, kind: 'user' as const, name: 'u' }
    const deleted = await mocks.handlers.get(IpcChannel.DeleteKubeConfigEntry)?.({}, delArgs)
    expect(storeMocks.deleteEntry).toHaveBeenCalledWith(file, 'user', 'u')
    expect(deleted).toEqual(storeMocks.content)

    const defaultArgs = { file, contextName: 'ctx-a' }
    const setDefault = await mocks.handlers.get(IpcChannel.SetDefaultKubeContext)?.({}, defaultArgs)
    expect(storeMocks.setDefault).toHaveBeenCalledWith(file, 'ctx-a')
    expect(setDefault).toEqual(storeMocks.content)
  })

  it('refuses to save or delete the currently connected context', async () => {
    const { manager } = fakeManager()
    manager.getConnection.mockReturnValue({ contextName: 'ctx-a', server: '' })
    register(manager)

    const saveArgs = {
      file,
      kind: 'context' as const,
      name: 'ctx-a',
      context: { name: 'ctx-a', cluster: 'c', user: 'u' },
    }
    await expect(
      mocks.handlers.get(IpcChannel.SaveKubeConfigEntry)?.({}, saveArgs),
    ).rejects.toThrow(/currently connected/)
    expect(storeMocks.saveEntry).not.toHaveBeenCalled()

    const delArgs = { file, kind: 'context' as const, name: 'ctx-a' }
    await expect(
      mocks.handlers.get(IpcChannel.DeleteKubeConfigEntry)?.({}, delArgs),
    ).rejects.toThrow(/currently connected/)
    expect(storeMocks.deleteEntry).not.toHaveBeenCalled()

    // A different context is not affected by the guard.
    const otherArgs = {
      file,
      kind: 'context' as const,
      name: 'ctx-b',
      context: { name: 'ctx-b', cluster: 'c', user: 'u' },
    }
    await mocks.handlers.get(IpcChannel.SaveKubeConfigEntry)?.({}, otherArgs)
    expect(storeMocks.saveEntry).toHaveBeenCalledWith(otherArgs)
  })

  it('reloads the kubeconfig and notifies the renderer after each mutation', async () => {
    const { manager } = fakeManager()
    register(manager)

    await mocks.handlers.get(IpcChannel.SaveKubeConfigEntry)?.(
      {},
      { file, kind: 'user', yaml: 'apiVersion: v1\nkind: User\n' },
    )
    expect(manager.loadKubeConfig).toHaveBeenCalledTimes(1)
    expect(mocks.send).toHaveBeenCalledWith(null, IpcEvent.KubeConfigChanged, {
      file,
      content: storeMocks.content,
    })

    manager.loadKubeConfig.mockClear()
    mocks.send.mockClear()

    await mocks.handlers.get(IpcChannel.DeleteKubeConfigEntry)?.(
      {},
      { file, kind: 'cluster', name: 'c' },
    )
    expect(manager.loadKubeConfig).toHaveBeenCalledTimes(1)
    expect(mocks.send).toHaveBeenCalledWith(null, IpcEvent.KubeConfigChanged, {
      file,
      content: storeMocks.content,
    })

    manager.loadKubeConfig.mockClear()
    mocks.send.mockClear()

    await mocks.handlers.get(IpcChannel.SetDefaultKubeContext)?.({}, { file, contextName: 'ctx-a' })
    expect(manager.loadKubeConfig).toHaveBeenCalledTimes(1)
    expect(mocks.send).toHaveBeenCalledWith(null, IpcEvent.KubeConfigChanged, {
      file,
      content: storeMocks.content,
    })
  })
})

import https from 'node:https'
import type { KubeConfig } from '@kubernetes/client-node'
import type { ResourceType } from '@shared/ipc'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { K8sClientManager } from './client'

// k8sRequest is the shared low-level HTTP primitive behind the metadata-only
// list, patch, evict, apply and create paths. Mocking it here keeps these
// tests about the client's decision logic (paths, headers, bodies) instead of
// the HTTP transport, which has its own tests in http-client.test.ts.
const k8sRequest = vi.hoisted(() => vi.fn())
vi.mock('./http-client', () => ({ k8sRequest }))

const denied = (code = 403): Error => Object.assign(new Error('Forbidden'), { code })

/** An empty, single-page Kubernetes list response. */
const page = <T>(items: T[], resourceVersion = '1') => ({ items, metadata: { resourceVersion } })

/** Sets a private API client field on a manager, bypassing connect(). */
const setClient = (manager: K8sClientManager, field: string, client: unknown): K8sClientManager => {
  Reflect.set(manager, field, client)
  return manager
}

/** A manager whose generated API clients all return empty single-page lists. */
function connected(overrides: Record<string, Record<string, unknown>> = {}): K8sClientManager {
  const empty = () => async () => page([])
  const manager = new K8sClientManager()
  setClient(manager, 'core', {
    listNamespace: empty(),
    listNode: empty(),
    listNamespacedPod: empty(),
    listPodForAllNamespaces: empty(),
    listNamespacedService: empty(),
    listServiceForAllNamespaces: empty(),
    listNamespacedPersistentVolumeClaim: empty(),
    listPersistentVolumeClaimForAllNamespaces: empty(),
    listNamespacedReplicationController: empty(),
    listReplicationControllerForAllNamespaces: empty(),
    listNamespacedEndpoints: empty(),
    listEndpointsForAllNamespaces: empty(),
    listNamespacedServiceAccount: empty(),
    listServiceAccountForAllNamespaces: empty(),
    listNamespacedResourceQuota: empty(),
    listResourceQuotaForAllNamespaces: empty(),
    listNamespacedLimitRange: empty(),
    listLimitRangeForAllNamespaces: empty(),
    ...overrides.core,
  })
  setClient(manager, 'apps', {
    listNamespacedDeployment: empty(),
    listDeploymentForAllNamespaces: empty(),
    listNamespacedReplicaSet: empty(),
    listReplicaSetForAllNamespaces: empty(),
    listNamespacedDaemonSet: empty(),
    listDaemonSetForAllNamespaces: empty(),
    listNamespacedStatefulSet: empty(),
    listStatefulSetForAllNamespaces: empty(),
    ...overrides.apps,
  })
  setClient(manager, 'batch', {
    listNamespacedJob: empty(),
    listJobForAllNamespaces: empty(),
    listNamespacedCronJob: empty(),
    listCronJobForAllNamespaces: empty(),
    ...overrides.batch,
  })
  setClient(manager, 'networking', {
    listNamespacedIngress: empty(),
    listIngressForAllNamespaces: empty(),
    listNamespacedNetworkPolicy: empty(),
    listNetworkPolicyForAllNamespaces: empty(),
    ...overrides.networking,
  })
  setClient(manager, 'rbac', {
    listNamespacedRole: empty(),
    listRoleForAllNamespaces: empty(),
    listNamespacedRoleBinding: empty(),
    listRoleBindingForAllNamespaces: empty(),
    listClusterRole: empty(),
    listClusterRoleBinding: empty(),
    ...overrides.rbac,
  })
  setClient(manager, 'autoscaling', {
    listNamespacedHorizontalPodAutoscaler: empty(),
    listHorizontalPodAutoscalerForAllNamespaces: empty(),
    ...overrides.autoscaling,
  })
  setClient(manager, 'policy', {
    listNamespacedPodDisruptionBudget: empty(),
    listPodDisruptionBudgetForAllNamespaces: empty(),
    ...overrides.policy,
  })
  setClient(manager, 'apiextensions', {
    listCustomResourceDefinition: empty(),
    ...overrides.apiextensions,
  })
  return manager
}

beforeEach(() => {
  k8sRequest.mockReset()
  vi.restoreAllMocks()
})

describe('listResources', () => {
  it('lists a namespaced resource type with the namespace and page size', async () => {
    const listNamespacedPod = vi.fn(async () => page([{ metadata: { name: 'web' } }]))
    const manager = connected({ core: { listNamespacedPod } })

    const items = await manager.listResources({ resourceType: 'pods', namespace: 'shop' })

    expect(items).toEqual([{ metadata: { name: 'web' } }])
    expect(listNamespacedPod).toHaveBeenCalledWith({ namespace: 'shop', limit: 500 })
  })

  it('lists a cluster-scoped resource type without a namespace', async () => {
    const listNode = vi.fn(async () => page([{ metadata: { name: 'node1' } }]))
    const manager = connected({ core: { listNode } })

    const items = await manager.listResources({ resourceType: 'nodes' })

    expect(items).toEqual([{ metadata: { name: 'node1' } }])
    expect(listNode).toHaveBeenCalledWith({ limit: 500 })
  })

  it('lists secrets as metadata only through the raw request path', async () => {
    const manager = connected()
    k8sRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        items: [{ metadata: { name: 'tls' } }],
        metadata: { resourceVersion: '7' },
      }),
    })

    const items = await manager.listResources({ resourceType: 'secrets', namespace: 'shop' })

    expect(items).toEqual([{ metadata: { name: 'tls' } }])
    expect(k8sRequest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        method: 'GET',
        path: '/api/v1/namespaces/shop/secrets',
        searchParams: { limit: '500' },
      }),
    )
  })

  it('lists a namespaced custom resource', async () => {
    const getAPIResources = vi.fn(async () => ({
      resources: [{ name: 'widgets', kind: 'Widget', namespaced: true }],
    }))
    const listNamespacedCustomObject = vi.fn(async () => page([{ metadata: { name: 'w1' } }]))
    const manager = setClient(new K8sClientManager(), 'custom', {
      getAPIResources,
      listNamespacedCustomObject,
    })

    const items = await manager.listResources({
      resourceType: 'cr:example.com/v1/widgets' as ResourceType,
      namespace: 'shop',
    })

    expect(items).toEqual([{ metadata: { name: 'w1' } }])
    expect(listNamespacedCustomObject).toHaveBeenCalledWith({
      group: 'example.com',
      version: 'v1',
      plural: 'widgets',
      namespace: 'shop',
      limit: 500,
    })
  })

  it('lists a cluster-scoped custom resource across all namespaces', async () => {
    const getAPIResources = vi.fn(async () => ({
      resources: [{ name: 'clusterwidgets', kind: 'ClusterWidget', namespaced: false }],
    }))
    const listClusterCustomObject = vi.fn(async () => page([{ metadata: { name: 'cw1' } }]))
    const manager = setClient(new K8sClientManager(), 'custom', {
      getAPIResources,
      listClusterCustomObject,
    })

    await manager.listResources({
      resourceType: 'cr:example.com/v1/clusterwidgets' as ResourceType,
    })

    expect(listClusterCustomObject).toHaveBeenCalledWith({
      group: 'example.com',
      version: 'v1',
      plural: 'clusterwidgets',
      limit: 500,
    })
  })
})

describe('getResource', () => {
  it('reads a namespaced resource with an explicit namespace', async () => {
    const readNamespacedPod = vi.fn(async (opts: { name: string }) => ({
      metadata: { name: opts.name },
    }))
    const manager = setClient(new K8sClientManager(), 'core', { readNamespacedPod })

    await manager.getResource({ resourceType: 'pods', namespace: 'shop', name: 'web' })

    expect(readNamespacedPod).toHaveBeenCalledWith({ name: 'web', namespace: 'shop' })
  })

  it('falls back to the default namespace when none is given', async () => {
    const readNamespacedService = vi.fn(async () => ({ metadata: { name: 'web' } }))
    const manager = setClient(new K8sClientManager(), 'core', { readNamespacedService })

    await manager.getResource({ resourceType: 'services', name: 'web' })

    expect(readNamespacedService).toHaveBeenCalledWith({ name: 'web', namespace: 'default' })
  })

  it('reads a cluster-scoped custom resource', async () => {
    const getAPIResources = vi.fn(async () => ({
      resources: [{ name: 'clusterwidgets', kind: 'ClusterWidget', namespaced: false }],
    }))
    const getClusterCustomObject = vi.fn(async () => ({ metadata: { name: 'cw1' } }))
    const manager = setClient(new K8sClientManager(), 'custom', {
      getAPIResources,
      getClusterCustomObject,
    })

    await manager.getResource({
      resourceType: 'cr:example.com/v1/clusterwidgets' as ResourceType,
      name: 'cw1',
    })

    expect(getClusterCustomObject).toHaveBeenCalledWith({
      group: 'example.com',
      version: 'v1',
      plural: 'clusterwidgets',
      name: 'cw1',
    })
  })
})

describe('deleteResource', () => {
  it('deletes a namespaced resource', async () => {
    const deleteNamespacedPod = vi.fn(async () => undefined)
    const manager = setClient(new K8sClientManager(), 'core', { deleteNamespacedPod })

    await manager.deleteResource({ resourceType: 'pods', namespace: 'shop', name: 'web' })

    expect(deleteNamespacedPod).toHaveBeenCalledWith({ name: 'web', namespace: 'shop' })
  })

  it('deletes a cluster-scoped resource without a namespace', async () => {
    const deleteNamespace = vi.fn(async () => undefined)
    const manager = setClient(new K8sClientManager(), 'core', { deleteNamespace })

    await manager.deleteResource({ resourceType: 'namespaces', name: 'shop' })

    expect(deleteNamespace).toHaveBeenCalledWith({ name: 'shop' })
  })
})

describe('patchResource', () => {
  it('sends a merge patch to the resource path', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValue({ status: 200, body: '' })

    await manager.patchResource({
      ref: { resourceType: 'deployments', namespace: 'shop', name: 'web' },
      patchType: 'merge',
      patch: { spec: { replicas: 3 } },
    })

    expect(k8sRequest).toHaveBeenCalledWith(expect.anything(), {
      method: 'PATCH',
      path: '/apis/apps/v1/namespaces/shop/deployments/web',
      contentType: 'application/merge-patch+json',
      body: JSON.stringify({ spec: { replicas: 3 } }),
    })
  })

  it('uses the json-patch content type for json patches', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValue({ status: 200, body: '' })

    await manager.patchResource({
      ref: { resourceType: 'services', namespace: 'shop', name: 'web' },
      patchType: 'json',
      patch: [{ op: 'replace', path: '/spec/type', value: 'NodePort' }],
    })

    expect(k8sRequest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ contentType: 'application/json-patch+json' }),
    )
  })
})

describe('evictPod', () => {
  it('POSTs an Eviction object to the eviction subresource', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValue({ status: 200, body: '' })

    await manager.evictPod('shop', 'web')

    expect(k8sRequest).toHaveBeenCalledWith(expect.anything(), {
      method: 'POST',
      path: '/api/v1/namespaces/shop/pods/web/eviction',
      contentType: 'application/json',
      body: JSON.stringify({
        apiVersion: 'policy/v1',
        kind: 'Eviction',
        metadata: { name: 'web', namespace: 'shop' },
      }),
    })
  })
})

describe('applyYaml', () => {
  it('server-side applies a YAML document with the force field manager', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValue({ status: 200, body: '' })
    const yaml =
      'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n  namespace: shop\n'

    await manager.applyYaml(yaml)

    expect(k8sRequest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        method: 'PATCH',
        path: '/apis/apps/v1/namespaces/shop/deployments/web',
        contentType: 'application/apply-patch+yaml',
        searchParams: { fieldManager: 'k8sorganizer', force: 'true' },
      }),
    )
  })

  it('strips managedFields and resourceVersion from a prior GET', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValue({ status: 200, body: '' })
    const yaml = [
      'apiVersion: v1',
      'kind: ConfigMap',
      'metadata:',
      '  name: cfg',
      '  namespace: shop',
      '  resourceVersion: "123"',
      '  managedFields:',
      '    - apiVersion: v1',
      'data:',
      '  key: value',
      '',
    ].join('\n')

    await manager.applyYaml(yaml)

    const body = k8sRequest.mock.calls[0][1].body as string
    expect(body).not.toContain('resourceVersion')
    expect(body).not.toContain('managedFields')
    expect(body).toContain('key: value')
  })

  it('rejects a document missing apiVersion, kind or name', async () => {
    const manager = new K8sClientManager()
    await expect(manager.applyYaml('apiVersion: v1\nkind: ConfigMap\n')).rejects.toThrow(
      'YAML must contain apiVersion, kind and metadata.name',
    )
    expect(k8sRequest).not.toHaveBeenCalled()
  })
})

describe('createYaml', () => {
  const yaml = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: cfg\n  namespace: shop\n'

  it('applies when the resource does not exist yet', async () => {
    const manager = new K8sClientManager()
    k8sRequest
      .mockResolvedValueOnce({ status: 404, body: '' }) // existence check
      .mockResolvedValueOnce({ status: 200, body: '' }) // apply

    await manager.createYaml(yaml)

    const [existence, apply] = k8sRequest.mock.calls
    expect(existence[1]).toMatchObject({ method: 'GET', throwOnError: false })
    expect(apply[1]).toMatchObject({ method: 'PATCH', contentType: 'application/apply-patch+yaml' })
  })

  it('refuses to overwrite an existing resource', async () => {
    const manager = new K8sClientManager()
    k8sRequest.mockResolvedValueOnce({ status: 200, body: '' }) // exists

    await expect(manager.createYaml(yaml)).rejects.toThrow('already exists')
  })
})

describe('listNamespaces', () => {
  it('returns sorted, non-empty namespace names', async () => {
    const listNamespace = vi.fn(async () => ({
      items: [{ metadata: { name: 'beta' } }, { metadata: { name: 'alpha' } }, { metadata: {} }],
    }))
    const manager = setClient(new K8sClientManager(), 'core', { listNamespace })

    expect(await manager.listNamespaces()).toEqual(['alpha', 'beta'])
  })
})

describe('listEvents', () => {
  it('filters events by involved object and sorts newest first', async () => {
    const listNamespacedEvent = vi.fn(async () => ({
      items: [
        { metadata: { name: 'a' }, lastTimestamp: '2026-01-01T00:00:00Z' },
        { metadata: { name: 'b' }, eventTime: '2026-01-03T00:00:00Z' },
      ],
    }))
    const manager = setClient(new K8sClientManager(), 'core', { listNamespacedEvent })

    const events = await manager.listEvents({
      resourceType: 'pods',
      namespace: 'shop',
      name: 'web',
    })

    expect(listNamespacedEvent).toHaveBeenCalledWith({
      namespace: 'shop',
      fieldSelector: 'involvedObject.name=web,involvedObject.kind=Pod',
    })
    expect(events.map((e) => (e as { metadata: { name: string } }).metadata.name)).toEqual([
      'b',
      'a',
    ])
  })
})

describe('listTlsSecrets', () => {
  it('selects only secrets of type kubernetes.io/tls', async () => {
    const listSecretForAllNamespaces = vi.fn(async () => page([{ metadata: { name: 'tls' } }]))
    const manager = setClient(new K8sClientManager(), 'core', { listSecretForAllNamespaces })

    expect(await manager.listTlsSecrets()).toEqual([{ metadata: { name: 'tls' } }])
    expect(listSecretForAllNamespaces).toHaveBeenCalledWith({
      fieldSelector: 'type=kubernetes.io/tls',
    })
  })
})

describe('listAllEvents', () => {
  it('returns events newest first across the cluster', async () => {
    const listEventForAllNamespaces = vi.fn(async () => ({
      items: [
        { metadata: { name: 'old' }, lastTimestamp: '2026-01-01T00:00:00Z' },
        { metadata: { name: 'new' }, eventTime: '2026-01-03T00:00:00Z' },
      ],
    }))
    const manager = setClient(new K8sClientManager(), 'core', { listEventForAllNamespaces })

    const events = await manager.listAllEvents()
    expect(events.map((e) => (e as { metadata: { name: string } }).metadata.name)).toEqual([
      'new',
      'old',
    ])
  })
})

describe('listNamespaceStats', () => {
  it('counts objects and pods per namespace', async () => {
    const manager = connected({
      core: {
        listPodForAllNamespaces: async () =>
          page([
            { metadata: { namespace: 'shop', name: 'web-1' } },
            { metadata: { namespace: 'shop', name: 'web-2' } },
          ]),
        listServiceForAllNamespaces: async () =>
          page([{ metadata: { namespace: 'shop', name: 'web' } }]),
      },
    })
    k8sRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ items: [], metadata: { resourceVersion: '1' } }),
    })

    expect(await manager.listNamespaceStats()).toEqual({ shop: { objects: 3, pods: 2 } })
  })

  it('skips resource types the user cannot list (RBAC)', async () => {
    const manager = connected({
      core: {
        listPodForAllNamespaces: async () => {
          throw denied()
        },
        listServiceForAllNamespaces: async () =>
          page([{ metadata: { namespace: 'shop', name: 'web' } }]),
      },
    })
    k8sRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ items: [], metadata: { resourceVersion: '1' } }),
    })

    expect(await manager.listNamespaceStats()).toEqual({ shop: { objects: 1, pods: 0 } })
  })
})

describe('countNamespaceContents', () => {
  it('counts only non-empty kinds and sorts by kind name', async () => {
    const manager = connected({
      core: {
        listNamespacedPod: async () => page([{ metadata: {} }, { metadata: {} }]),
        listNamespacedService: async () => page([{ metadata: {} }]),
      },
    })
    k8sRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ items: [], metadata: { resourceVersion: '1' } }),
    })

    const counts = await manager.countNamespaceContents('shop')

    expect(counts).toEqual([
      { kind: 'Pod', resourceType: 'pods', count: 2 },
      { kind: 'Service', resourceType: 'services', count: 1 },
    ])
  })
})

describe('connection lifecycle', () => {
  it('lists contexts with the current one flagged', () => {
    const manager = new K8sClientManager()
    const kc = Reflect.get(manager, 'kc') as KubeConfig
    kc.loadFromOptions({
      clusters: [{ name: 'c', server: 'https://127.0.0.1' }],
      users: [{ name: 'u' }],
      contexts: [
        { name: 'ctx-a', cluster: 'c', user: 'u' },
        { name: 'ctx-b', cluster: 'c', user: 'u' },
      ],
      currentContext: 'ctx-b',
    })

    expect(manager.listContexts()).toEqual([
      { name: 'ctx-a', cluster: 'c', user: 'u', current: false },
      { name: 'ctx-b', cluster: 'c', user: 'u', current: true },
    ])
  })

  it('connect rejects an unknown context', async () => {
    const manager = new K8sClientManager()
    Reflect.get(manager, 'kc').loadFromOptions({
      clusters: [{ name: 'c', server: 'https://127.0.0.1' }],
      users: [{ name: 'u' }],
      contexts: [{ name: 'ctx', cluster: 'c', user: 'u' }],
      currentContext: 'ctx',
    })

    await expect(manager.connect('missing')).rejects.toThrow('Context not found in kubeconfig')
  })

  it('connect builds clients, reads the version and reports the connection', async () => {
    const manager = new K8sClientManager()
    const kc = Reflect.get(manager, 'kc') as KubeConfig
    kc.loadFromOptions({
      clusters: [{ name: 'c', server: 'https://127.0.0.1' }],
      users: [{ name: 'u', token: 't' }],
      contexts: [{ name: 'ctx', cluster: 'c', user: 'u' }],
      currentContext: 'ctx',
    })
    vi.spyOn(kc, 'makeApiClient').mockReturnValue({
      getCode: async () => ({ gitVersion: 'v1.2.3' }),
    } as never)
    const onConnection = vi.fn()
    manager.onConnection(onConnection)

    const info = await manager.connect('ctx')

    expect(info).toEqual({ contextName: 'ctx', server: 'https://127.0.0.1', version: 'v1.2.3' })
    expect(onConnection).toHaveBeenCalledWith(info)
    expect(manager.getConnection()).toEqual(info)
  })

  it('disconnect clears the connection and notifies with null', () => {
    const manager = new K8sClientManager()
    const onConnection = vi.fn()
    manager.onConnection(onConnection)

    manager.disconnect()

    expect(manager.getConnection()).toBeNull()
    expect(onConnection).toHaveBeenCalledWith(null)
  })
})

describe('log streaming', () => {
  function streamHarness(statusCode?: number) {
    const manager = new K8sClientManager()
    const kc = Reflect.get(manager, 'kc') as KubeConfig
    kc.loadFromOptions({
      clusters: [{ name: 'c', server: 'https://127.0.0.1' }],
      users: [{ name: 'u', token: 't' }],
      contexts: [{ name: 'ctx', cluster: 'c', user: 'u' }],
      currentContext: 'ctx',
    })
    const handlers: Record<string, (value?: unknown) => void> = {}
    const reqHandlers: Record<string, (error?: unknown) => void> = {}
    const req = {
      end: vi.fn(),
      // Destroying a live log stream surfaces as an 'error' on the request,
      // which startLogs treats as intentional once the stream was stopped.
      destroy: vi.fn(() => reqHandlers.error?.(new Error('destroyed'))),
      on: vi.fn((event: string, listener: (error?: unknown) => void) => {
        reqHandlers[event] = listener
        return req
      }),
    }
    const request = vi.spyOn(https, 'request').mockImplementation(((
      _url: unknown,
      _opts: unknown,
      callback: (res: unknown) => void,
    ) => {
      const res = {
        statusCode,
        on: (event: string, listener: (value?: unknown) => void) => {
          handlers[event] = listener
          return res
        },
      }
      callback(res)
      return req as never
    }) as never)
    return { manager, handlers, req, request }
  }

  it('streams chunks and resolves when the stream ends', async () => {
    const { manager, handlers, request } = streamHarness(200)
    const onChunk = vi.fn()
    const onEnd = vi.fn()

    const running = manager.startLogs(
      { streamId: 's', pod: 'p', namespace: 'n', container: 'c', previous: true },
      onChunk,
      onEnd,
    )
    await vi.waitFor(() => expect(request).toHaveBeenCalled())

    handlers.data?.(Buffer.from('hello\n'))
    handlers.end?.()
    await running

    expect(onChunk).toHaveBeenCalledWith('hello\n')
    expect(onEnd).toHaveBeenCalled()
    expect(String(request.mock.calls[0][0])).toContain('/api/v1/namespaces/n/pods/p/log')
  })

  it('rejects and reports end on a non-2xx response', async () => {
    const { manager, handlers, request } = streamHarness(500)
    const onChunk = vi.fn()
    const onEnd = vi.fn()

    const running = manager.startLogs({ streamId: 's', pod: 'p', namespace: 'n' }, onChunk, onEnd)
    await vi.waitFor(() => expect(request).toHaveBeenCalled())

    handlers.data?.(Buffer.from('boom'))
    handlers.end?.()

    await expect(running).rejects.toThrow('Log stream failed (500): boom')
    expect(onChunk).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalled()
  })

  it('stopLogs destroys the underlying request', async () => {
    const { manager, req, request } = streamHarness(200)

    const running = manager.startLogs(
      { streamId: 's', pod: 'p', namespace: 'n' },
      () => undefined,
      () => undefined,
    )
    await vi.waitFor(() => expect(request).toHaveBeenCalled())

    manager.stopLogs('s')

    expect(req.destroy).toHaveBeenCalled()
    await running.catch(() => undefined)
  })
})

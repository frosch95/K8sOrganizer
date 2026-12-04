import { describe, expect, it, vi } from 'vitest'
import { parse as parseYaml } from 'yaml'

import {
  actionsFor,
  jobFromCronJob,
  podsToDrain,
  previousTemplate,
  restartPatch,
  runAction,
} from './actions'

const now = new Date('2026-12-04T10:00:00Z')

function fakeApi(overrides: Record<string, unknown> = {}) {
  return {
    patchResource: vi.fn(async (_args: unknown) => null),
    evictPod: vi.fn(async (_args: { namespace: string; name: string }) => null),
    createYaml: vi.fn(async (_yaml: string) => null),
    getResource: vi.fn(async (_ref: unknown): Promise<unknown> => ({})),
    listResources: vi.fn(async (_query: unknown): Promise<unknown[]> => []),
    ...overrides,
  }
}
type Api = Parameters<typeof runAction>[4]
type Fake = ReturnType<typeof fakeApi>
const run = (
  api: Fake,
  id: Parameters<typeof runAction>[0],
  type: string,
  item: Parameters<typeof runAction>[2],
  options: Parameters<typeof runAction>[3] = {},
) => runAction(id, type, item, { now, ...options }, api as unknown as Api)

const deployment = { metadata: { name: 'web', namespace: 'shop' }, spec: { paused: false } }

describe('actionsFor', () => {
  it('offers the kubectl actions of each kind', () => {
    const ids = (type: string) => actionsFor(type).map((a) => a.id)
    expect(ids('deployments')).toEqual(['restart', 'scale', 'pause', 'resume', 'rollback'])
    expect(ids('statefulsets')).toEqual(['restart', 'scale'])
    expect(ids('daemonsets')).toEqual(['restart'])
    expect(ids('replicasets')).toEqual(['scale'])
    expect(ids('cronjobs')).toEqual(['trigger', 'suspend', 'unsuspend'])
    expect(ids('jobs')).toEqual(['suspend', 'unsuspend'])
    expect(ids('nodes')).toEqual(['cordon', 'uncordon', 'drain'])
    expect(ids('pods')).toEqual(['evict'])
    expect(ids('configmaps')).toEqual([])
  })

  it('hides actions that fit the current state of no item', () => {
    const ids = (type: string, items: object[]) => actionsFor(type, items).map((a) => a.id)
    expect(ids('deployments', [deployment])).not.toContain('resume')
    expect(ids('deployments', [{ spec: { paused: true } }])).not.toContain('pause')
    // Mixed selection: both directions make sense for some item.
    expect(ids('nodes', [{ spec: {} }, { spec: { unschedulable: true } }])).toEqual([
      'cordon',
      'uncordon',
      'drain',
    ])
  })
})

describe('patches', () => {
  it('restarts through the pod template annotation, like kubectl rollout restart', () => {
    expect(restartPatch(now)).toEqual({
      spec: {
        template: {
          metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': now.toISOString() } },
        },
      },
    })
  })

  it('sends merge patches for the simple actions', async () => {
    const api = fakeApi()
    await run(api, 'scale', 'deployments', deployment, { replicas: 3 })
    await run(api, 'pause', 'deployments', deployment)
    await run(api, 'unsuspend', 'cronjobs', { metadata: { name: 'nightly', namespace: 'ops' } })
    await run(api, 'cordon', 'nodes', { metadata: { name: 'node-1' } })
    expect(api.patchResource.mock.calls.map((c) => c[0])).toEqual([
      {
        ref: { resourceType: 'deployments', namespace: 'shop', name: 'web' },
        patchType: 'merge',
        patch: { spec: { replicas: 3 } },
      },
      {
        ref: { resourceType: 'deployments', namespace: 'shop', name: 'web' },
        patchType: 'merge',
        patch: { spec: { paused: true } },
      },
      {
        ref: { resourceType: 'cronjobs', namespace: 'ops', name: 'nightly' },
        patchType: 'merge',
        patch: { spec: { suspend: false } },
      },
      {
        ref: { resourceType: 'nodes', namespace: undefined, name: 'node-1' },
        patchType: 'merge',
        patch: { spec: { unschedulable: true } },
      },
    ])
  })

  it('rejects an invalid replica count without calling the API', async () => {
    const api = fakeApi()
    await expect(run(api, 'scale', 'deployments', deployment, { replicas: -1 })).rejects.toThrow(
      'Replicas',
    )
    await expect(run(api, 'scale', 'deployments', deployment, { replicas: 1.5 })).rejects.toThrow()
    expect(api.patchResource).not.toHaveBeenCalled()
  })
})

describe('rollback', () => {
  const rev = (n: number) => ({ 'deployment.kubernetes.io/revision': String(n) })
  const rs = (n: number, image: string, owner = 'uid-web') => ({
    metadata: { annotations: rev(n), ownerReferences: [{ uid: owner, kind: 'Deployment' }] },
    spec: {
      template: {
        metadata: { labels: { app: 'web', 'pod-template-hash': `h${n}` } },
        spec: { containers: [{ name: 'web', image }] },
      },
    },
  })
  const current = { metadata: { uid: 'uid-web', annotations: rev(3) } }
  const web2 = {
    metadata: { labels: { app: 'web' } },
    spec: { containers: [{ name: 'web', image: 'web:2' }] },
  }

  it('picks the newest older revision of this deployment and drops the hash label', () => {
    const replicaSets = [rs(1, 'web:1'), rs(3, 'web:3'), rs(2, 'web:2'), rs(5, 'other', 'uid-x')]
    expect(previousTemplate(current, replicaSets)).toEqual(web2)
    expect(previousTemplate(current, [rs(3, 'web:3')])).toBeNull()
  })

  it('replaces the whole template with a JSON patch', async () => {
    const api = fakeApi({
      getResource: vi.fn(async () => current),
      listResources: vi.fn(async () => [rs(2, 'web:2'), rs(3, 'web:3')]),
    })
    await run(api, 'rollback', 'deployments', deployment)
    expect(api.listResources).toHaveBeenCalledWith({
      resourceType: 'replicasets',
      namespace: 'shop',
    })
    expect(api.patchResource).toHaveBeenCalledWith({
      ref: { resourceType: 'deployments', namespace: 'shop', name: 'web' },
      patchType: 'json',
      patch: [{ op: 'replace', path: '/spec/template', value: web2 }],
    })
  })

  it('explains when there is nothing to roll back to', async () => {
    const api = fakeApi({ getResource: vi.fn(async () => current) })
    await expect(run(api, 'rollback', 'deployments', deployment)).rejects.toThrow(
      'no previous revision',
    )
  })
})

describe('run a CronJob now', () => {
  const cron = {
    metadata: { name: 'nightly-backup', namespace: 'ops', uid: 'uid-cron' },
    spec: {
      jobTemplate: {
        metadata: { labels: { app: 'backup' } },
        spec: { template: { spec: { restartPolicy: 'Never' } } },
      },
    },
  }

  it('builds a job owned by the CronJob from its template', () => {
    const job = jobFromCronJob(cron, now) as {
      metadata: { name: string; ownerReferences: { uid: string }[]; annotations: object }
      spec: unknown
    }
    expect(job.metadata.name).toMatch(/^nightly-backup-manual-[0-9a-z]+$/)
    expect(job.metadata.ownerReferences[0].uid).toBe('uid-cron')
    expect(job.metadata.annotations).toEqual({ 'cronjob.kubernetes.io/instantiate': 'manual' })
    expect(job.spec).toEqual(cron.spec.jobTemplate.spec)
  })

  it('keeps generated names within 63 characters', () => {
    const long = { ...cron, metadata: { ...cron.metadata, name: 'x'.repeat(80) } }
    const name = (jobFromCronJob(long, now).metadata as { name: string }).name
    expect(name.length).toBeLessThanOrEqual(63)
  })

  it('creates the job from the freshly read CronJob', async () => {
    const api = fakeApi({ getResource: vi.fn(async () => cron) })
    await run(api, 'trigger', 'cronjobs', cron)
    const created = parseYaml(api.createYaml.mock.calls[0][0])
    expect(created).toMatchObject({ kind: 'Job', metadata: { namespace: 'ops' } })
  })
})

describe('drain', () => {
  const pod = (name: string, node: string, extra: object = {}) => ({
    metadata: { name, namespace: 'shop', ...extra },
    spec: { nodeName: node },
  })
  const pods = [
    pod('web-1', 'node-1'),
    pod('web-2', 'node-2'),
    pod('fluentd', 'node-1', { ownerReferences: [{ kind: 'DaemonSet' }] }),
    pod('kube-proxy', 'node-1', { annotations: { 'kubernetes.io/config.mirror': 'x' } }),
    pod('db-0', 'node-1', { ownerReferences: [{ kind: 'StatefulSet' }] }),
  ]

  it('evicts the pods of the node except DaemonSet and mirror pods', () => {
    expect(podsToDrain('node-1', pods).map((p) => p.metadata.name)).toEqual(['web-1', 'db-0'])
  })

  it('cordons first, then evicts, and reports pods that could not be evicted', async () => {
    const api = fakeApi({
      listResources: vi.fn(async () => pods),
      evictPod: vi.fn(async ({ name }: { name: string }) => {
        if (name === 'db-0') throw new Error('429 TooManyRequests: Cannot evict pod (PDB)')
        return null
      }),
    })
    await expect(run(api, 'drain', 'nodes', { metadata: { name: 'node-1' } })).rejects.toThrow(
      'Cordoned, but 1 of 2 pods could not be evicted',
    )
    expect(api.patchResource).toHaveBeenCalledWith(
      expect.objectContaining({ patch: { spec: { unschedulable: true } } }),
    )
    expect(api.evictPod.mock.calls.map((c) => c[0])).toEqual([
      { namespace: 'shop', name: 'web-1' },
      { namespace: 'shop', name: 'db-0' },
    ])
  })
})

describe('evict', () => {
  it('evicts a single pod through the Eviction API', async () => {
    const api = fakeApi()
    await run(api, 'evict', 'pods', { metadata: { name: 'web-1', namespace: 'shop' } })
    expect(api.evictPod).toHaveBeenCalledWith({ namespace: 'shop', name: 'web-1' })
  })
})

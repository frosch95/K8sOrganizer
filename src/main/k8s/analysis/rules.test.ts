import { describe, expect, it } from 'vitest'

import { labelSelectorCovers, parseQuantity, podConfigReferences, selectorMatches } from './helpers'

import { warningEvents } from './rules/events'
import { failedJobs, hpaProblems, jobsWithoutTtl } from './rules/jobs'
import {
  ingressConflicts,
  ingressesWithoutService,
  ingressWithoutTls,
  loadBalancersWithoutAddress,
  namespacesWithoutNetworkPolicy,
  servicesWithoutPods,
  serviceTargetPortMismatch,
} from './rules/networking'
import {
  cordonedNodes,
  nodeOvercommit,
  nodesNotReady,
  resourceQuotasNearLimit,
} from './rules/nodes'
import {
  frequentRestarts,
  latestImageTag,
  missingResourceLimits,
  podsInErrorState,
  podsStuckTerminating,
  podsWithoutController,
} from './rules/pods'
import {
  insecurePodSpec,
  rbacWildcard,
  riskyRbacBindings,
  tlsCertsExpiring,
} from './rules/security'
import {
  pvcNotBound,
  releasedPersistentVolumes,
  unusedConfigMaps,
  unusedPvcs,
  unusedSecrets,
  unusedServiceAccounts,
} from './rules/storage'
import {
  missingHealthProbes,
  missingPdb,
  selectorMismatch,
  singleReplica,
  unhealthyRollouts,
} from './rules/workloads'

const pod = (namespace: string, name: string, labels: Record<string, string>, spec = {}) => ({
  metadata: { namespace, name, labels },
  spec,
})

const service = (
  namespace: string,
  name: string,
  { selector, type }: { selector?: Record<string, string>; type?: string } = {},
) => ({
  metadata: { namespace, name },
  spec: { ...(selector ? { selector } : {}), ...(type ? { type } : {}) },
})

describe('selectorMatches', () => {
  it('matches only when every selector entry equals the label', () => {
    expect(selectorMatches({ app: 'web', tier: 'fe' }, { app: 'web', tier: 'fe' })).toBe(true)
    // Extra labels on the pod do not matter; every selector entry must match.
    expect(selectorMatches({ app: 'web', tier: 'fe' }, { app: 'web' })).toBe(true)
    expect(selectorMatches({ app: 'web' }, { app: 'api' })).toBe(false)
    expect(selectorMatches({ app: 'web' }, {})).toBe(false)
  })
})

describe('servicesWithoutPods', () => {
  const readyStatus = { conditions: [{ type: 'Ready', status: 'True' }] }

  it('flags services whose selector matches no pod in the namespace', () => {
    const findings = servicesWithoutPods(
      [
        service('shop', 'web', { selector: { app: 'web' } }),
        service('shop', 'db', { selector: { app: 'db' } }),
        service('other', 'web', { selector: { app: 'web' } }),
      ],
      [{ ...pod('shop', 'web-1', { app: 'web' }), status: readyStatus }],
    )
    expect(findings.map((f) => `${f.namespace}/${f.name}`)).toEqual(['shop/db', 'other/web'])
    expect(findings[0].ref).toEqual({
      resourceType: 'services',
      namespace: 'shop',
      name: 'db',
    })
  })

  it('flags services whose matching pods are all not ready', () => {
    const findings = servicesWithoutPods(
      [
        service('shop', 'web', { selector: { app: 'web' } }),
        service('shop', 'api', { selector: { app: 'api' } }),
      ],
      [
        pod('shop', 'web-1', { app: 'web' }),
        {
          ...pod('shop', 'web-2', { app: 'web' }),
          status: { conditions: [{ type: 'Ready', status: 'False' }] },
        },
        pod('shop', 'api-1', { app: 'api' }),
        { ...pod('shop', 'api-2', { app: 'api' }), status: readyStatus },
      ],
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'web: Selector matches 2 pods, none ready — no ready endpoints',
    ])
  })

  it('ignores services without selector and ExternalName services', () => {
    const findings = servicesWithoutPods(
      [
        service('shop', 'manual'),
        service('shop', 'ext', { type: 'ExternalName' }),
        service('shop', 'empty-sel', { selector: {} }),
      ],
      [],
    )
    expect(findings).toEqual([])
  })
})

describe('ingressesWithoutService', () => {
  const ingress = (namespace: string, name: string, spec: unknown) => ({
    metadata: { namespace, name },
    spec,
  })

  it('flags rule backends and the default backend when the service is missing', () => {
    const findings = ingressesWithoutService(
      [
        ingress('shop', 'web', {
          defaultBackend: { service: { name: 'default-svc' } },
          rules: [
            {
              http: {
                paths: [
                  { path: '/', backend: { service: { name: 'web' } } },
                  { path: '/api', backend: { service: { name: 'api' } } },
                ],
              },
            },
          ],
        }),
      ],
      [service('shop', 'web')],
    )
    expect(findings).toHaveLength(1)
    expect(findings[0].namespace).toBe('shop')
    expect(findings[0].name).toBe('web')
    expect(findings[0].message).toContain('api')
    expect(findings[0].message).toContain('default-svc')
    expect(findings[0].message).not.toContain('web')
    expect(findings[0].ref?.resourceType).toBe('ingresses')
  })

  it('does not flag ingresses whose backends all exist', () => {
    const findings = ingressesWithoutService(
      [
        ingress('shop', 'ok', {
          rules: [{ http: { paths: [{ backend: { service: { name: 'web' } } }] } }],
        }),
      ],
      [service('shop', 'web')],
    )
    expect(findings).toEqual([])
  })
})

describe('podConfigReferences', () => {
  it('collects configmap and secret references from volumes, envFrom and env', () => {
    const refs = podConfigReferences([
      pod(
        'shop',
        'p1',
        {},
        {
          volumes: [
            { name: 'cfg', configMap: { name: 'app-config' } },
            { name: 'sec', secret: { secretName: 'app-secret' } },
            {
              name: 'proj',
              projected: {
                sources: [{ configMap: { name: 'proj-cm' } }, { secret: { name: 'proj-sec' } }],
              },
            },
          ],
          containers: [
            {
              name: 'c',
              envFrom: [
                { configMapRef: { name: 'envfrom-cm' } },
                { secretRef: { name: 'envfrom-sec' } },
              ],
              env: [
                { name: 'A', valueFrom: { configMapKeyRef: { name: 'env-cm' } } },
                { name: 'B', valueFrom: { secretKeyRef: { name: 'env-sec' } } },
              ],
            },
          ],
          initContainers: [{ name: 'init', envFrom: [{ configMapRef: { name: 'init-cm' } }] }],
        },
      ),
    ])
    expect([...refs.configMaps].sort()).toEqual([
      'shop/app-config',
      'shop/env-cm',
      'shop/envfrom-cm',
      'shop/init-cm',
      'shop/proj-cm',
    ])
    expect([...refs.secrets].sort()).toEqual([
      'shop/app-secret',
      'shop/env-sec',
      'shop/envfrom-sec',
      'shop/proj-sec',
    ])
  })
})

describe('unusedConfigMaps', () => {
  it('flags configmaps no pod references, skipping the injected CA bundle', () => {
    const findings = unusedConfigMaps(
      [
        { metadata: { namespace: 'shop', name: 'used-cm' } },
        { metadata: { namespace: 'shop', name: 'orphan-cm' } },
        { metadata: { namespace: 'shop', name: 'kube-root-ca.crt' } },
      ],
      [
        pod(
          'shop',
          'p1',
          {},
          {
            volumes: [{ name: 'v', configMap: { name: 'used-cm' } }],
          },
        ),
      ],
    )
    expect(findings.map((f) => f.name)).toEqual(['orphan-cm'])
    expect(findings[0].ref).toEqual({
      resourceType: 'configmaps',
      namespace: 'shop',
      name: 'orphan-cm',
    })
  })
})

describe('podsInErrorState', () => {
  const podWith = (phase: string, status: Record<string, unknown> = {}) => ({
    metadata: { namespace: 'shop', name: 'p1', labels: {} },
    spec: { containers: [{ name: 'c', image: 'img' }] },
    status: { phase, ...status },
  })

  it('flags Failed and Pending pods and known waiting reasons, but not healthy pods', () => {
    const findings = podsInErrorState([
      podWith('Failed', { reason: 'Evicted' }),
      podWith('Pending'),
      podWith('Running', {
        containerStatuses: [{ name: 'c', state: { waiting: { reason: 'CrashLoopBackOff' } } }],
      }),
      podWith('Running', {
        containerStatuses: [{ name: 'c', state: { running: {} } }],
      }),
      podWith('Succeeded'),
    ])
    expect(findings.map((f) => f.name)).toEqual(['p1', 'p1', 'p1'])
    expect(findings[0].message).toBe('Pod phase Failed (Evicted)')
    expect(findings[1].message).toBe('Pending')
    expect(findings[2].message).toBe('Container waiting: CrashLoopBackOff')
    expect(findings[0].ref).toEqual({ resourceType: 'pods', namespace: 'shop', name: 'p1' })
  })
})

describe('podsInErrorState pending threshold', () => {
  const now = Date.parse('2026-12-08T12:00:00Z')
  const pending = (name: string, creationTimestamp: unknown, status: object = {}) => ({
    metadata: { namespace: 'shop', name, creationTimestamp },
    status: { phase: 'Pending', ...status },
  })

  it('skips freshly pending pods but flags stale, unschedulable and broken ones', () => {
    const findings = podsInErrorState(
      [
        pending('starting', '2026-12-08T11:58:00Z'),
        pending('stale', new Date('2026-12-08T11:50:00Z')),
        pending('unschedulable', '2026-12-08T11:59:00Z', {
          conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable' }],
        }),
        pending('bad-image', '2026-12-08T11:59:00Z', {
          containerStatuses: [{ name: 'c', state: { waiting: { reason: 'ImagePullBackOff' } } }],
        }),
        pending('creating', '2026-12-08T11:59:00Z', {
          containerStatuses: [{ name: 'c', state: { waiting: { reason: 'ContainerCreating' } } }],
        }),
      ],
      now,
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'stale: Pending',
      'unschedulable: Pending (Unschedulable)',
      'bad-image: Pending (ImagePullBackOff)',
    ])
  })
})

describe('frequentRestarts', () => {
  it('flags OOMKilled containers and high restart counts only', () => {
    const p = (statuses: Record<string, unknown>[]) => ({
      metadata: { namespace: 'shop', name: 'p1', labels: {} },
      spec: { containers: [{ name: 'c', image: 'img' }] },
      status: { phase: 'Running', containerStatuses: statuses },
    })
    const findings = frequentRestarts([
      p([{ name: 'c', restartCount: 2, lastState: { terminated: { reason: 'OOMKilled' } } }]),
      p([{ name: 'c', restartCount: 7 }]),
      p([{ name: 'c', restartCount: 1 }]),
    ])
    expect(findings).toHaveLength(2)
    expect(findings[0].message).toContain('OOMKilled')
    expect(findings[1].message).toContain('7 times')
  })
})

describe('missingResourceLimits', () => {
  it('flags containers with missing requests/limits and skips fully configured pods', () => {
    const p = (resources: unknown) => ({
      metadata: { namespace: 'shop', name: 'p1', labels: {} },
      spec: { containers: [{ name: 'c', image: 'img', resources }] },
    })
    const findings = missingResourceLimits([
      p({ requests: { cpu: '100m' } }),
      p({ requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: '500m', memory: '256Mi' } }),
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].message).toContain('c: requests.memory')
    expect(findings[0].message).toContain('c: limits.cpu')
    expect(findings[0].message).not.toContain('requests.cpu')
  })
})

describe('latestImageTag', () => {
  it('flags missing tags and latest, but not pinned tags (registry ports included)', () => {
    const p = (image: string) => ({
      metadata: { namespace: 'shop', name: 'p1', labels: {} },
      spec: { containers: [{ name: 'c', image }] },
    })
    const findings = latestImageTag([
      p('nginx'),
      p('nginx:latest'),
      p('registry:5000/team/app'),
      p('registry:5000/team/app:1.2.3'),
    ])
    // All but the pinned image are flagged; the registry port is not a tag.
    expect(findings).toHaveLength(3)
    expect(findings.map((f) => f.message).join(' ')).toContain('nginx:latest')
    expect(findings.map((f) => f.message).join(' ')).toContain('registry:5000/team/app')
    expect(findings.map((f) => f.message).join(' ')).not.toContain('1.2.3')
  })
})

describe('missingHealthProbes', () => {
  it('flags workloads whose template containers lack liveness or readiness probes', () => {
    const deployment = (name: string, containers: unknown[]) => ({
      metadata: { namespace: 'shop', name },
      spec: { template: { spec: { containers } } },
    })
    const findings = missingHealthProbes([
      {
        resourceType: 'deployments',
        items: [
          deployment('web', [{ name: 'app', livenessProbe: {}, readinessProbe: {} }]),
          deployment('api', [{ name: 'app', readinessProbe: {} }]),
        ],
      },
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].name).toBe('api')
    expect(findings[0].message).toBe('No health probes on: app: liveness')
    expect(findings[0].ref).toEqual({ resourceType: 'deployments', namespace: 'shop', name: 'api' })
  })
})

describe('selectorMismatch', () => {
  it('flags workloads whose selector does not cover the template labels', () => {
    const deployment = (selector: unknown, labels: Record<string, string>) => ({
      metadata: { namespace: 'shop', name: 'web' },
      spec: { selector, template: { metadata: { labels }, spec: { containers: [] } } },
    })
    const findings = selectorMismatch([
      {
        resourceType: 'deployments',
        items: [
          deployment({ matchLabels: { app: 'web' } }, { app: 'web', tier: 'fe' }),
          deployment({ matchLabels: { app: 'web' } }, { app: 'api' }),
          deployment(
            { matchExpressions: [{ key: 'app', operator: 'In', values: ['web'] }] },
            { app: 'web' },
          ),
        ],
      },
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].name).toBe('web')
    expect(findings[0].message).toContain('does not match template labels')
  })

  it('supports all Kubernetes label selector operators', () => {
    expect(
      labelSelectorCovers(
        { matchExpressions: [{ key: 'app', operator: 'NotIn', values: ['api'] }] },
        { app: 'web' },
      ),
    ).toBe(true)
    expect(
      labelSelectorCovers(
        { matchExpressions: [{ key: 'app', operator: 'NotIn', values: ['web'] }] },
        { app: 'web' },
      ),
    ).toBe(false)
    expect(
      labelSelectorCovers(
        { matchExpressions: [{ key: 'tier', operator: 'NotIn', values: ['backend'] }] },
        {},
      ),
    ).toBe(true)
    expect(
      labelSelectorCovers({ matchExpressions: [{ key: 'tier', operator: 'DoesNotExist' }] }, {}),
    ).toBe(true)
    expect(
      labelSelectorCovers(
        { matchExpressions: [{ key: 'tier', operator: 'DoesNotExist' }] },
        { tier: 'frontend' },
      ),
    ).toBe(false)
    expect(
      labelSelectorCovers({ matchExpressions: [{ key: 'app', operator: 'Unknown' }] }, {}),
    ).toBe(false)
  })

  it('reports unsupported operators instead of ignoring them', () => {
    const findings = selectorMismatch([
      {
        resourceType: 'deployments',
        items: [
          {
            metadata: { namespace: 'shop', name: 'web' },
            spec: {
              selector: { matchExpressions: [{ key: 'app', operator: 'Unknown' }] },
              template: { metadata: { labels: { app: 'web' } } },
            },
          },
        ],
      },
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].message).toContain('unsupported selector operator')
    expect(findings[0].message).toContain('Unknown')
  })
})

describe('serviceTargetPortMismatch', () => {
  it('does not validate numeric targetPorts against optional container port declarations', () => {
    const svc = {
      metadata: { namespace: 'shop', name: 'web' },
      spec: {
        selector: { app: 'web' },
        ports: [
          { port: 80, targetPort: 8080 },
          { port: 443, targetPort: 'https' },
          { port: 8081, targetPort: 8081 },
        ],
      },
    }
    const webPod = {
      metadata: { namespace: 'shop', name: 'web-1', labels: { app: 'web' } },
      spec: {
        containers: [{ name: 'c', ports: [{ containerPort: 8081, name: 'http' }] }],
      },
    }
    const findings = serviceTargetPortMismatch([svc], [webPod])
    expect(findings).toHaveLength(1)
    expect(findings[0].message).toContain('targetPort "https"')
    expect(findings[0].message).not.toContain('targetPort 8080')
    expect(findings[0].message).not.toContain('8081 (')
    expect(findings[0].ref).toEqual({ resourceType: 'services', namespace: 'shop', name: 'web' })
  })

  it('skips services without matching pods', () => {
    const svc = {
      metadata: { namespace: 'shop', name: 'ghost' },
      spec: { selector: { app: 'ghost' }, ports: [{ port: 80, targetPort: 9999 }] },
    }
    expect(serviceTargetPortMismatch([svc], [])).toEqual([])
  })

  it('requires named targetPorts to resolve on every selected pod', () => {
    const svc = {
      metadata: { namespace: 'shop', name: 'web' },
      spec: {
        selector: { app: 'web' },
        ports: [{ port: 80, targetPort: 'http' }],
      },
    }
    const findings = serviceTargetPortMismatch(
      [svc],
      [
        pod(
          'shop',
          'web-1',
          { app: 'web' },
          {
            containers: [{ ports: [{ name: 'http', containerPort: 8080 }] }],
          },
        ),
        pod(
          'shop',
          'web-2',
          { app: 'web' },
          {
            containers: [{ ports: [{ name: 'web', containerPort: 8080 }] }],
          },
        ),
      ],
    )
    expect(findings).toHaveLength(1)
    expect(findings[0].message).toContain('every selected pod')
  })

  it('requires a named targetPort to resolve with the service protocol', () => {
    const findings = serviceTargetPortMismatch(
      [
        {
          metadata: { namespace: 'shop', name: 'dns' },
          spec: {
            selector: { app: 'dns' },
            ports: [{ port: 53, protocol: 'UDP', targetPort: 'dns' }],
          },
        },
      ],
      [
        pod(
          'shop',
          'dns-1',
          { app: 'dns' },
          { containers: [{ ports: [{ name: 'dns', containerPort: 53, protocol: 'TCP' }] }] },
        ),
      ],
    )
    expect(findings).toHaveLength(1)
  })
})

describe('unusedServiceAccounts', () => {
  it('flags SAs no pod uses; pods without explicit SA count as using "default"', () => {
    const findings = unusedServiceAccounts(
      [
        { metadata: { namespace: 'shop', name: 'default' } },
        { metadata: { namespace: 'shop', name: 'builder' } },
        { metadata: { namespace: 'shop', name: 'used-sa' } },
      ],
      [pod('shop', 'p1', {}), pod('shop', 'p2', {}, { serviceAccountName: 'used-sa' })],
    )
    expect(findings.map((f) => f.name)).toEqual(['builder'])
    expect(findings[0].ref).toEqual({
      resourceType: 'serviceaccounts',
      namespace: 'shop',
      name: 'builder',
    })
  })
})

describe('pvcNotBound', () => {
  it('flags PVCs not Bound and PVs in Failed phase', () => {
    const findings = pvcNotBound(
      [
        { metadata: { namespace: 'shop', name: 'data' }, status: { phase: 'Pending' } },
        { metadata: { namespace: 'shop', name: 'ok' }, status: { phase: 'Bound' } },
      ],
      [{ metadata: { name: 'pv-broken' }, status: { phase: 'Failed' } }],
    )
    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({
      name: 'data',
      ref: { resourceType: 'persistentvolumeclaims', namespace: 'shop', name: 'data' },
    })
    expect(findings[0].message).toContain('Pending')
    expect(findings[1]).toMatchObject({
      name: 'pv-broken',
      ref: { resourceType: 'persistentvolumes', name: 'pv-broken' },
    })
  })
})

describe('unusedPvcs', () => {
  it('flags PVCs no pod mounts', () => {
    const findings = unusedPvcs(
      [
        { metadata: { namespace: 'shop', name: 'used-data' } },
        { metadata: { namespace: 'shop', name: 'orphan-data' } },
      ],
      [
        pod(
          'shop',
          'p1',
          {},
          { volumes: [{ name: 'v', persistentVolumeClaim: { claimName: 'used-data' } }] },
        ),
      ],
    )
    expect(findings.map((f) => f.name)).toEqual(['orphan-data'])
    expect(findings[0].ref?.resourceType).toBe('persistentvolumeclaims')
  })
})

describe('nodesNotReady', () => {
  it('flags NotReady nodes and pressure conditions', () => {
    const node = (conditions: unknown[]) => ({
      metadata: { name: 'node1' },
      status: { conditions },
    })
    const findings = nodesNotReady([
      node([
        { type: 'Ready', status: 'True' },
        { type: 'MemoryPressure', status: 'False' },
      ]),
      node([
        { type: 'Ready', status: 'False' },
        { type: 'DiskPressure', status: 'True' },
      ]),
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].name).toBe('node1')
    expect(findings[0].message).toBe('NotReady, DiskPressure')
    expect(findings[0].ref).toEqual({ resourceType: 'nodes', name: 'node1' })
  })
})

describe('singleReplica', () => {
  it('flags deployments/statefulsets with one or default replicas', () => {
    const w = (name: string, replicas?: number) => ({
      metadata: { namespace: 'shop', name },
      spec: replicas === undefined ? {} : { replicas },
    })
    const findings = singleReplica({
      resourceType: 'deployments',
      items: [w('a', 1), w('b'), w('c', 3)],
    })
    expect(findings.map((f) => f.name)).toEqual(['a', 'b'])
    expect(findings[0].message).toContain('Single replica')
    expect(findings[1].message).toContain('default')
    expect(findings[0].ref).toEqual({ resourceType: 'deployments', namespace: 'shop', name: 'a' })
  })
})

describe('missingPdb', () => {
  it('flags multi-replica workloads without a covering PDB only', () => {
    const w = (name: string, replicas: number) => ({
      metadata: { namespace: 'shop', name },
      spec: {
        replicas,
        template: { metadata: { labels: { app: name } }, spec: { containers: [] } },
      },
    })
    const pdb = {
      metadata: { namespace: 'shop', name: 'web-pdb' },
      spec: { selector: { matchLabels: { app: 'web' } } },
    }
    const findings = missingPdb(
      [{ resourceType: 'deployments', items: [w('web', 3), w('api', 2), w('solo', 1)] }],
      [pdb],
    )
    expect(findings.map((f) => f.name)).toEqual(['api'])
    expect(findings[0].message).toContain('no PodDisruptionBudget')
    expect(findings[0].ref).toEqual({ resourceType: 'deployments', namespace: 'shop', name: 'api' })
  })
})

describe('jobsWithoutTtl', () => {
  it('flags jobs without ttlSecondsAfterFinished', () => {
    const findings = jobsWithoutTtl([
      { metadata: { namespace: 'shop', name: 'migrate' }, spec: {} },
      { metadata: { namespace: 'shop', name: 'cleanup' }, spec: { ttlSecondsAfterFinished: 3600 } },
    ])
    expect(findings.map((f) => f.name)).toEqual(['migrate'])
    expect(findings[0].ref).toEqual({ resourceType: 'jobs', namespace: 'shop', name: 'migrate' })
  })
})

describe('ingressWithoutTls', () => {
  it('flags ingresses without spec.tls', () => {
    const findings = ingressWithoutTls([
      { metadata: { namespace: 'shop', name: 'web' }, spec: { rules: [] } },
      {
        metadata: { namespace: 'shop', name: 'secure' },
        spec: { tls: [{ hosts: ['a.example'] }] },
      },
    ])
    expect(findings.map((f) => f.name)).toEqual(['web'])
    expect(findings[0].ref).toEqual({ resourceType: 'ingresses', namespace: 'shop', name: 'web' })
  })
})

describe('insecurePodSpec', () => {
  it('flags privileged/hostNetwork/non-root/capability issues, skips hardened pods', () => {
    const findings = insecurePodSpec([
      {
        metadata: { namespace: 'shop', name: 'bad', labels: {} },
        spec: {
          hostNetwork: true,
          containers: [
            {
              name: 'c',
              securityContext: { privileged: true, capabilities: { add: ['SYS_ADMIN', 'CHOWN'] } },
            },
          ],
        },
      },
      {
        metadata: { namespace: 'shop', name: 'good', labels: {} },
        spec: {
          securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [
            {
              name: 'c',
              securityContext: { runAsNonRoot: true, capabilities: { drop: ['ALL'] } },
            },
          ],
        },
      },
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].message).toContain('hostNetwork')
    expect(findings[0].message).toContain('c: privileged')
    expect(findings[0].message).toContain('SYS_ADMIN')
    expect(findings[0].message).not.toContain('CHOWN')
    expect(findings[0].message).toContain('runAsNonRoot not enforced')
  })

  it('requires a seccomp profile and dropping all capabilities', () => {
    const hardened = { runAsNonRoot: true, capabilities: { drop: ['ALL'] } }
    const findings = insecurePodSpec([
      {
        metadata: { namespace: 'shop', name: 'no-seccomp' },
        spec: { containers: [{ name: 'c', securityContext: hardened }] },
      },
      {
        metadata: { namespace: 'shop', name: 'container-seccomp' },
        spec: {
          containers: [
            {
              name: 'c',
              securityContext: { ...hardened, seccompProfile: { type: 'Localhost' } },
            },
          ],
        },
      },
      {
        metadata: { namespace: 'shop', name: 'caps' },
        spec: {
          securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [
            { name: 'app', securityContext: { capabilities: { drop: ['NET_RAW'] } } },
            { name: 'side', securityContext: hardened },
          ],
        },
      },
    ])
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'no-seccomp: no seccompProfile (RuntimeDefault)',
      'caps: capabilities not dropped (drop: [ALL]): app',
    ])
  })
})

describe('rbacWildcard', () => {
  it('flags roles/clusterroles with wildcard rule fields', () => {
    const findings = rbacWildcard([
      {
        resourceType: 'clusterroles',
        items: [
          {
            metadata: { name: 'admin' },
            rules: [{ apiGroups: ['*'], resources: ['*'], verbs: ['*'] }],
          },
          {
            metadata: { name: 'reader' },
            rules: [{ apiGroups: [''], resources: ['pods'], verbs: ['get'] }],
          },
        ],
      },
      {
        resourceType: 'roles',
        items: [
          {
            metadata: { namespace: 'shop', name: 'wild' },
            rules: [{ resources: ['secrets'], verbs: ['*'] }],
          },
        ],
      },
    ])
    expect(findings.map((f) => f.name).sort()).toEqual(['admin', 'wild'])
    expect(findings[0].message).toContain('apiGroups')
    expect(findings.find((f) => f.name === 'wild')?.ref).toEqual({
      resourceType: 'roles',
      namespace: 'shop',
      name: 'wild',
    })
  })
})

describe('tlsCertsExpiring', () => {
  // Self-signed certs generated for this test: "soon" expires in 10 days,
  // "ok" in 365 days.
  const CERT_SOON = `-----BEGIN CERTIFICATE-----
MIIDDzCCAfegAwIBAgIUY9OUrx26hSd1gvwRc9mtVPv1oRAwDQYJKoZIhvcNAQEL
BQAwFzEVMBMGA1UEAwwMc29vbi5leGFtcGxlMB4XDTI2MTIwNzE4MTYzNloXDTI2
MTIxNzE4MTYzNlowFzEVMBMGA1UEAwwMc29vbi5leGFtcGxlMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEA5JrL+iTyezePAIFq/4QOeUdM54PXxQaC6TwP
abEZfUoeEikeGDXBon0r1RGQxAQoayskaETwV2E95rTFl+1lhiR61jm6fwJzWXMV
HSfJFFBkfgw1m7nT8kFpDw3uV+LSYCruJx9tztRDOKCt+KO4EA2GyNzb7V00SD/v
TidWVnfwPPRpie2zb5OMxeUWBc0o3Ufa+7ec36HiOZzPVvbVq4GKAMOkv+bokOOG
h0aefEf0QCs23Z8qwgIjELTtoRAzJBcHNH3vJpO6k+71eZ7B6gaocd8Sgue8olHn
BrzWUe0eJYjRI5rIC210nblL2eriGX1rSmJY4/P9EYJB3+Rz2wIDAQABo1MwUTAd
BgNVHQ4EFgQUC+tW18jW4Gv9S8Ewt3gWl/k8YRAwHwYDVR0jBBgwFoAUC+tW18jW
4Gv9S8Ewt3gWl/k8YRAwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOC
AQEATOwnboy/HhUnafXMH66ofnt5Wqd/MfNQePvLSPQOc3lDja2P2CeQRiyH0Rnp
RCwGFYy2qWL9KBpYwHrAX0t9Z79e/rgvtNbGtEPgFeZWl6sucaMQq8OQQ24fVvHo
2ucyZduHr9hEmrV5vpyPAurvtGSFMpUCfI7OOR6ceXAUkUaC4f7/zMypkUqHsnEN
iRmoKY3Z3wZj9RuIsgRFtczCj5m/yqaWa3t0MznIHlABM1bgM3xfcYApAzFRBI0T
lRavjF+AhtDlJnC6bn0sVDde0X1hB1PH49p+YVBdwrTSXaPkH0GwVbx1XV8nkTtR
1gePZ2shQsWFG+u4g9ANz/chUg==
-----END CERTIFICATE-----`
  const CERT_OK = `-----BEGIN CERTIFICATE-----
MIIDCzCCAfOgAwIBAgIUW7sAVL46bu0el8fwTGx664xMmlowDQYJKoZIhvcNAQEL
BQAwFTETMBEGA1UEAwwKb2suZXhhbXBsZTAeFw0yNjEyMDcxODE2MzZaFw0yNzEy
MDcxODE2MzZaMBUxEzARBgNVBAMMCm9rLmV4YW1wbGUwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQDam+DATJyf0pcocfPi3aA5NEEitcdo8bB+38Sj/2FD
QXqmWMouvd6zrGp3JGuttdHNQwMjfTXrbaD8d1K+yVTWlnzJur8YRjooNvq8CmIi
q86u0kS0etcGJHI3u4qn+7eJCOAf7sjgrqmEsSekzHtW6XUpmOxx8wGa4y+tpIvf
oN6KiE6J/J8PMaYCCYWs3kdv0bxyvv/zow2DDF3Vosh8iwKZuV3JQj/C1VlZ9rkO
9rS1NxpRDUwl27xDv8YOaBNKET6teEejnXiIAZovFh41h/Lbe2t1XB2h8wMeNKzz
IWwJcrCtSIJHuTc+JlieKaKS7d3IsoXOzlIxHeKr7z/JAgMBAAGjUzBRMB0GA1Ud
DgQWBBRYRo0YIeRY0z5R48Ft61CERUnNjjAfBgNVHSMEGDAWgBRYRo0YIeRY0z5R
48Ft61CERUnNjjAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQAu
s51yOgKKAipT2zMLqx7Bjsx4XMbqOIWzc4lQVik+nU66vjCuRcMMV0GjJAIRT0wb
5uVUDIC0nfjbiWtC47tPHDBW4Pb07dab6dqqRz7Dhu81LWZa+xAQxWidj3nHePZ1
CUgsOrpV6hjcf1MH/HT5HE88Dl0kWiJmKelpeAbtLX3hen7yKKF9lPTyYv87c/ii
XaExjq7VyEuU1St0viet86X/jiSwWFsIISwsg9CT63keXzcZ9c8HYZuXmhFq+SRN
yQWtvfzwJ7Wt7+lNZXWS8YCq6zHbra5IJl/nnT40FUv0zdNPOi+qKsOYT2Ek9WC5
XVmnh092IU5FO7pprPl+
-----END CERTIFICATE-----`

  const tlsSecret = (name: string, pem: string) => ({
    metadata: { namespace: 'shop', name },
    data: { 'tls.crt': Buffer.from(pem).toString('base64') },
  })

  it('flags certificates expiring within 30 days, skips valid ones and unparseable data', () => {
    // Fixed reference date within the hardcoded certs' validity window:
    // CERT_SOON is valid 2026-12-07 → 2026-12-17, CERT_OK 2026-12-07 → 2027-12-07.
    const now = new Date('2026-12-10T00:00:00Z').getTime()
    const findings = tlsCertsExpiring(
      [
        tlsSecret('soon', CERT_SOON),
        tlsSecret('ok', CERT_OK),
        {
          metadata: { namespace: 'shop', name: 'broken' },
          data: { 'tls.crt': Buffer.from('junk').toString('base64') },
        },
      ],
      now,
    )
    expect(findings.map((f) => f.name).sort()).toEqual(['broken', 'soon'])
    expect(findings.find((f) => f.name === 'soon')?.message).toContain('expires on')
    expect(findings.find((f) => f.name === 'broken')?.message).toContain('could not be parsed')
    expect(findings[0].ref?.resourceType).toBe('secrets')
  })
})

describe('warningEvents', () => {
  it('keeps only warning events with failure reasons and maps the involved object', () => {
    const findings = warningEvents([
      {
        type: 'Warning',
        reason: 'FailedScheduling',
        message: '0/3 nodes are available: insufficient cpu.',
        involvedObject: { kind: 'Pod', name: 'web-1', namespace: 'shop' },
      },
      {
        type: 'Normal',
        reason: 'Scheduled',
        involvedObject: { kind: 'Pod', name: 'web-1', namespace: 'shop' },
      },
      {
        type: 'Warning',
        reason: 'BackOff',
        message: 'Back-off restarting failed container',
        involvedObject: { kind: 'Pod', name: 'api-1', namespace: 'shop' },
      },
      {
        type: 'Warning',
        reason: 'SomethingCustom',
        involvedObject: { kind: 'Widget', name: 'w1', namespace: 'shop' },
      },
      {
        type: 'Warning',
        reason: 'NodeNotReady',
        message: 'Node node1 status is now: NodeNotReady',
        involvedObject: { kind: 'Node', name: 'node1' },
      },
    ])
    expect(findings.map((f) => f.name).sort()).toEqual(['api-1', 'node1', 'web-1'])
    const podFinding = findings.find((f) => f.name === 'web-1')
    expect(podFinding?.message).toContain('FailedScheduling')
    expect(podFinding?.message).toContain('insufficient cpu')
    expect(podFinding?.ref).toEqual({ resourceType: 'pods', namespace: 'shop', name: 'web-1' })
    const nodeFinding = findings.find((f) => f.name === 'node1')
    expect(nodeFinding?.ref).toEqual({ resourceType: 'nodes', name: 'node1' })
  })
})

describe('unusedSecrets', () => {
  it('flags unreferenced secrets but recognizes managed and referenced secrets', () => {
    const findings = unusedSecrets(
      [
        { metadata: { namespace: 'shop', name: 'used-sec' } },
        { metadata: { namespace: 'shop', name: 'orphan-sec' } },
        { metadata: { namespace: 'shop', name: 'pull-secret' } },
        { metadata: { namespace: 'shop', name: 'sa-pull-secret' } },
        { metadata: { namespace: 'shop', name: 'sa-secret' } },
        { metadata: { namespace: 'shop', name: 'ingress-secret' } },
        {
          metadata: {
            namespace: 'shop',
            name: 'default-token-abc',
            labels: {},
            annotations: { 'kubernetes.io/service-account.name': 'default' },
          },
        },
        {
          metadata: {
            namespace: 'shop',
            name: 'sh.helm.release.v1.web.v1',
            labels: { owner: 'helm' },
          },
          type: 'helm.sh/release.v1',
        },
      ],
      [
        pod(
          'shop',
          'p1',
          {},
          {
            imagePullSecrets: [{ name: 'pull-secret' }],
            containers: [
              { name: 'c', env: [{ valueFrom: { secretKeyRef: { name: 'used-sec' } } }] },
            ],
          },
        ),
      ],
      [
        {
          metadata: { namespace: 'shop', name: 'builder' },
          imagePullSecrets: [{ name: 'sa-pull-secret' }],
          secrets: [{ name: 'sa-secret' }],
        },
      ],
      [
        {
          metadata: { namespace: 'shop', name: 'web' },
          spec: { tls: [{ secretName: 'ingress-secret' }] },
        },
      ],
    )
    expect(findings.map((f) => f.name)).toEqual(['orphan-sec'])
    expect(findings[0].ref?.resourceType).toBe('secrets')
  })
})

describe('unhealthyRollouts', () => {
  const workload = (name: string, spec: object, status: object) => ({
    metadata: { namespace: 'shop', name },
    spec,
    status,
  })

  it('flags workloads with fewer ready pods than desired and stuck rollouts', () => {
    const findings = unhealthyRollouts([
      {
        resourceType: 'deployments',
        items: [
          workload('ok', { replicas: 2 }, { readyReplicas: 2 }),
          workload('degraded', { replicas: 3 }, { readyReplicas: 1 }),
          workload('default-replicas', {}, {}),
          workload('scaled-down', { replicas: 0 }, {}),
          workload(
            'stuck',
            { replicas: 1 },
            {
              readyReplicas: 1,
              conditions: [
                { type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded' },
              ],
            },
          ),
        ],
      },
      {
        resourceType: 'statefulsets',
        items: [workload('db', { replicas: 2 }, { readyReplicas: 0 })],
      },
      {
        resourceType: 'daemonsets',
        items: [
          workload('agent', {}, { desiredNumberScheduled: 3, numberReady: 2 }),
          workload('fine', {}, { desiredNumberScheduled: 3, numberReady: 3 }),
        ],
      },
    ])
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'degraded: 1/3 replicas ready',
      'default-replicas: 0/1 replicas ready',
      'stuck: rollout exceeded its progress deadline',
      'db: 0/2 replicas ready',
      'agent: 2/3 pods ready',
    ])
    expect(findings[3].ref).toEqual({ resourceType: 'statefulsets', namespace: 'shop', name: 'db' })
  })
})

describe('failedJobs', () => {
  const job = (name: string, conditions: object[]) => ({
    metadata: { namespace: 'ops', name },
    status: { conditions },
  })
  const cronjob = (name: string, spec: object, status: object) => ({
    metadata: { namespace: 'ops', name },
    spec,
    status,
  })

  it('flags failed jobs with their reason', () => {
    const findings = failedJobs(
      [
        job('broken', [{ type: 'Failed', status: 'True', reason: 'BackoffLimitExceeded' }]),
        job('done', [{ type: 'Complete', status: 'True' }]),
      ],
      [],
    )
    expect(findings).toEqual([
      {
        namespace: 'ops',
        name: 'broken',
        message: 'Job failed (BackoffLimitExceeded)',
        ref: { resourceType: 'jobs', namespace: 'ops', name: 'broken' },
      },
    ])
  })

  it('flags suspended cronjobs and cronjobs whose last run did not succeed', () => {
    const findings = failedJobs(
      [],
      [
        cronjob('paused', { suspend: true }, {}),
        cronjob(
          'healthy',
          {},
          { lastScheduleTime: '2026-12-01T10:00:00Z', lastSuccessfulTime: '2026-12-01T10:01:00Z' },
        ),
        cronjob(
          'failing',
          {},
          {
            lastScheduleTime: new Date('2026-12-02T10:00:00Z'),
            lastSuccessfulTime: new Date('2026-12-01T10:01:00Z'),
          },
        ),
        cronjob('never', {}, { lastScheduleTime: '2026-12-02T10:00:00Z' }),
        cronjob(
          'running',
          {},
          { lastScheduleTime: '2026-12-02T10:00:00Z', active: [{ name: 'running-1' }] },
        ),
      ],
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'paused: Suspended',
      'failing: Last run failed; last success 2026-12-01T10:01:00.000Z',
      'never: No successful run yet',
    ])
    expect(findings[0].ref?.resourceType).toBe('cronjobs')
  })
})

describe('namespacesWithoutNetworkPolicy', () => {
  const policy = (namespace: string, podSelector: object, policyTypes?: string[]) => ({
    metadata: { namespace, name: 'np' },
    spec: { podSelector, ...(policyTypes ? { policyTypes } : {}) },
  })

  it('flags namespaces without policies and pods not covered by an ingress policy', () => {
    const findings = namespacesWithoutNetworkPolicy(
      [
        pod('open', 'a', { app: 'a' }),
        pod('partial', 'web', { app: 'web' }),
        pod('partial', 'db', { app: 'db' }),
        pod('locked', 'x', { app: 'x' }),
        pod('kube-system', 'dns', { app: 'dns' }),
        pod('hostnet', 'agent', {}, { hostNetwork: true }),
        { ...pod('done', 'job-1', {}), status: { phase: 'Succeeded' } },
      ],
      [
        policy('partial', { matchLabels: { app: 'web' } }),
        policy('partial', { matchLabels: { app: 'db' } }, ['Egress']),
        policy('locked', {}),
      ],
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'open: No NetworkPolicy — 1 pod accepts traffic from anywhere',
      'partial: 1 of 2 pods not selected by any ingress NetworkPolicy',
    ])
    expect(findings[0].ref).toEqual({ resourceType: 'namespaces', name: 'open' })
  })
})

describe('riskyRbacBindings', () => {
  const binding = (
    name: string,
    roleRef: { kind: string; name: string },
    subjects: object[],
    namespace?: string,
    labels: Record<string, string> = {},
  ) => ({ metadata: { name, namespace, labels }, roleRef, subjects })

  const base = {
    roles: [
      {
        metadata: { namespace: 'shop', name: 'everything' },
        rules: [{ apiGroups: [''], resources: ['*'], verbs: ['*'] }],
      },
    ],
    clusterroles: [
      { metadata: { name: 'cluster-admin' }, rules: [{ resources: ['*'], verbs: ['*'] }] },
      { metadata: { name: 'view' }, rules: [{ resources: ['pods'], verbs: ['get'] }] },
    ],
    serviceaccounts: [
      { metadata: { namespace: 'shop', name: 'deployer' } },
      { metadata: { namespace: 'kube-system', name: 'ctrl' } },
    ],
  }

  it('flags admin grants to non-system subjects and dangling references', () => {
    const findings = riskyRbacBindings({
      ...base,
      clusterrolebindings: [
        binding('alice-admin', { kind: 'ClusterRole', name: 'cluster-admin' }, [
          { kind: 'User', name: 'alice' },
        ]),
        binding('ctrl-admin', { kind: 'ClusterRole', name: 'cluster-admin' }, [
          { kind: 'ServiceAccount', name: 'ctrl', namespace: 'kube-system' },
        ]),
        binding('system:masters', { kind: 'ClusterRole', name: 'cluster-admin' }, [
          { kind: 'Group', name: 'system:masters' },
        ]),
        binding(
          'bootstrap',
          { kind: 'ClusterRole', name: 'cluster-admin' },
          [{ kind: 'User', name: 'bob' }],
          undefined,
          { 'kubernetes.io/bootstrapping': 'rbac-defaults' },
        ),
        binding('viewers', { kind: 'ClusterRole', name: 'view' }, [{ kind: 'Group', name: 'dev' }]),
      ],
      rolebindings: [
        binding(
          'deployer-all',
          { kind: 'Role', name: 'everything' },
          [{ kind: 'ServiceAccount', name: 'deployer' }],
          'shop',
        ),
        binding(
          'dangling',
          { kind: 'Role', name: 'gone' },
          [{ kind: 'ServiceAccount', name: 'ghost' }],
          'shop',
        ),
      ],
    })
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'alice-admin: grants full admin (cluster-admin) to User alice',
      'deployer-all: grants full admin (everything) to ServiceAccount shop/deployer',
      'dangling: references missing Role "gone"; subject ServiceAccount shop/ghost does not exist',
    ])
    expect(findings[0].ref).toEqual({ resourceType: 'clusterrolebindings', name: 'alice-admin' })
    expect(findings[1].ref).toEqual({
      resourceType: 'rolebindings',
      namespace: 'shop',
      name: 'deployer-all',
    })
  })
})

describe('loadBalancersWithoutAddress', () => {
  it('flags LoadBalancer services without ingress address only', () => {
    const lb = (name: string, ingress?: object[]) => ({
      metadata: { namespace: 'shop', name },
      spec: { type: 'LoadBalancer' },
      status: { loadBalancer: ingress ? { ingress } : {} },
    })
    const findings = loadBalancersWithoutAddress([
      lb('pending'),
      lb('empty', []),
      lb('ip', [{ ip: '1.2.3.4' }]),
      lb('host', [{ hostname: 'lb.example.com' }]),
      service('shop', 'internal', { type: 'ClusterIP' }),
    ])
    expect(findings.map((f) => f.name)).toEqual(['pending', 'empty'])
    expect(findings[0].ref).toEqual({
      resourceType: 'services',
      namespace: 'shop',
      name: 'pending',
    })
  })
})

describe('hpaProblems', () => {
  const hpa = (name: string, spec: object, status: object = {}) => ({
    metadata: { namespace: 'shop', name },
    spec: { maxReplicas: 5, ...spec },
    status,
  })
  const deployment = (name: string, containers: object[]) => ({
    metadata: { namespace: 'shop', name },
    spec: { template: { spec: { containers } } },
  })
  const cpuMetric = [
    {
      type: 'Resource',
      resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: 80 } },
    },
  ]
  const targets = {
    deployments: [
      deployment('web', [{ name: 'app', resources: { requests: { cpu: '100m' } } }]),
      deployment('api', [
        { name: 'app' },
        { name: 'sidecar', resources: { requests: { cpu: '10m' } } },
      ]),
    ],
    statefulsets: [],
    replicasets: [],
  }

  it('flags missing targets, inactive scaling, maxed out HPAs and missing requests', () => {
    const findings = hpaProblems(
      [
        hpa(
          'healthy',
          { scaleTargetRef: { kind: 'Deployment', name: 'web' }, metrics: cpuMetric },
          { currentReplicas: 2 },
        ),
        hpa('orphan', { scaleTargetRef: { kind: 'Deployment', name: 'gone' } }),
        hpa(
          'no-metrics',
          { scaleTargetRef: { kind: 'Deployment', name: 'web' } },
          {
            conditions: [
              { type: 'ScalingActive', status: 'False', reason: 'FailedGetResourceMetric' },
            ],
          },
        ),
        hpa(
          'maxed',
          { scaleTargetRef: { kind: 'Deployment', name: 'web' } },
          { currentReplicas: 5 },
        ),
        hpa('no-request', {
          scaleTargetRef: { kind: 'Deployment', name: 'api' },
          metrics: cpuMetric,
        }),
        hpa('custom-kind', { scaleTargetRef: { kind: 'Rollout', name: 'x' } }),
      ],
      targets,
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'orphan: target Deployment "gone" not found',
      'no-metrics: scaling inactive (FailedGetResourceMetric)',
      'maxed: at maxReplicas (5)',
      'no-request: cpu utilization target but no cpu request: app',
    ])
    expect(findings[0].ref).toEqual({
      resourceType: 'horizontalpodautoscalers',
      namespace: 'shop',
      name: 'orphan',
    })
  })
})

describe('parseQuantity', () => {
  it('parses decimal, binary and milli quantities', () => {
    expect(parseQuantity('500m')).toBe(0.5)
    expect(parseQuantity('2')).toBe(2)
    expect(parseQuantity('1.5')).toBe(1.5)
    expect(parseQuantity('128Mi')).toBe(128 * 2 ** 20)
    expect(parseQuantity('2G')).toBe(2e9)
    expect(parseQuantity('1e3')).toBe(1000)
    expect(parseQuantity(4)).toBe(4)
    expect(parseQuantity('abc')).toBeUndefined()
    expect(parseQuantity('5Xi')).toBeUndefined()
    expect(parseQuantity(undefined)).toBeUndefined()
  })
})

describe('resourceQuotasNearLimit', () => {
  it('flags resources at or above 90% of their hard limit', () => {
    const findings = resourceQuotasNearLimit([
      {
        metadata: { namespace: 'shop', name: 'compute' },
        status: {
          hard: { pods: '10', 'requests.memory': '4Gi', 'limits.cpu': '4' },
          used: { pods: '9', 'requests.memory': '1Gi', 'limits.cpu': '4000m' },
        },
      },
      {
        metadata: { namespace: 'shop', name: 'relaxed' },
        status: { hard: { pods: '10' }, used: { pods: '2' } },
      },
    ])
    expect(findings).toEqual([
      {
        namespace: 'shop',
        name: 'compute',
        message: 'Nearly exhausted: pods 9/10 (90%), limits.cpu 4000m/4 (100%)',
        ref: { resourceType: 'resourcequotas', namespace: 'shop', name: 'compute' },
      },
    ])
  })
})

describe('cordonedNodes', () => {
  it('flags unschedulable nodes only', () => {
    const findings = cordonedNodes([
      { metadata: { name: 'n1' }, spec: { unschedulable: true } },
      { metadata: { name: 'n2' }, spec: {} },
    ])
    expect(findings.map((f) => f.name)).toEqual(['n1'])
    expect(findings[0].ref).toEqual({ resourceType: 'nodes', name: 'n1' })
  })
})

describe('podsStuckTerminating', () => {
  const now = Date.parse('2026-12-08T12:00:00Z')
  const terminating = (name: string, deletionTimestamp: unknown, finalizers?: string[]) => ({
    metadata: { namespace: 'shop', name, deletionTimestamp, ...(finalizers ? { finalizers } : {}) },
  })

  it('flags pods terminating for more than ten minutes', () => {
    const findings = podsStuckTerminating(
      [
        terminating('stuck', '2026-12-08T11:00:00Z', ['example.com/protect']),
        terminating('stuck-date', new Date('2026-12-08T11:45:00Z')),
        terminating('fresh', '2026-12-08T11:55:00Z'),
        pod('shop', 'running', {}),
      ],
      now,
    )
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'stuck: Terminating for 60 min (finalizers: example.com/protect)',
      'stuck-date: Terminating for 15 min',
    ])
  })
})

describe('releasedPersistentVolumes', () => {
  it('flags Released and Failed volumes', () => {
    const pv = (name: string, phase: string, spec: object = {}) => ({
      metadata: { name },
      spec,
      status: { phase },
    })
    const findings = releasedPersistentVolumes([
      pv('old', 'Released', {
        claimRef: { namespace: 'shop', name: 'data' },
        persistentVolumeReclaimPolicy: 'Retain',
      }),
      pv('broken', 'Failed'),
      pv('bound', 'Bound'),
      pv('free', 'Available'),
    ])
    expect(findings.map((f) => `${f.name}: ${f.message}`)).toEqual([
      'old: Phase Released, former claim shop/data, reclaim policy Retain',
      'broken: Phase Failed',
    ])
    expect(findings[0].ref).toEqual({ resourceType: 'persistentvolumes', name: 'old' })
  })
})

describe('podsWithoutController', () => {
  it('flags active pods without owner, skipping mirror, system and finished pods', () => {
    const findings = podsWithoutController([
      pod('shop', 'naked', {}),
      {
        metadata: { namespace: 'shop', name: 'owned', ownerReferences: [{ kind: 'ReplicaSet' }] },
      },
      {
        metadata: {
          namespace: 'shop',
          name: 'static',
          annotations: { 'kubernetes.io/config.mirror': 'abc' },
        },
      },
      pod('kube-system', 'etcd', {}),
      { ...pod('shop', 'done', {}), status: { phase: 'Succeeded' } },
    ])
    expect(findings.map((f) => f.name)).toEqual(['naked'])
  })
})

describe('ingressConflicts', () => {
  const ingress = (
    namespace: string,
    name: string,
    routes: [string | undefined, string | undefined][],
    ingressClassName?: string,
  ) => ({
    metadata: { namespace, name },
    spec: {
      ...(ingressClassName ? { ingressClassName } : {}),
      rules: routes.map(([host, path]) => ({ host, http: { paths: [{ path }] } })),
    },
  })

  it('flags ingresses of the same class sharing host and path', () => {
    const findings = ingressConflicts([
      ingress('shop', 'a', [
        ['shop.example.com', '/api'],
        ['shop.example.com', '/'],
      ]),
      ingress('web', 'b', [['shop.example.com', '/api']]),
      ingress('web', 'c', [['shop.example.com', '/api']], 'internal'),
      ingress('web', 'd', [['other.example.com', '/api']]),
      ingress('web', 'e', [[undefined, undefined]]),
      ingress('web', 'f', [[undefined, '/']]),
    ])
    expect(findings.map((f) => `${f.namespace}/${f.name}: ${f.message}`)).toEqual([
      'shop/a: shop.example.com/api also defined in web/b',
      'web/b: shop.example.com/api also defined in shop/a',
      'web/e: */ also defined in web/f',
      'web/f: */ also defined in web/e',
    ])
  })
})

describe('nodeOvercommit', () => {
  const node = (name: string, cpu: string, memory: string) => ({
    metadata: { name },
    status: { allocatable: { cpu, memory } },
  })
  const scheduled = (nodeName: string, cpu: string, memory: string, phase = 'Running') => ({
    metadata: { namespace: 'shop', name: `p-${nodeName}` },
    spec: { nodeName, containers: [{ name: 'c', resources: { limits: { cpu, memory } } }] },
    status: { phase },
  })

  it('flags nodes whose summed limits exceed the overcommit ratios', () => {
    const findings = nodeOvercommit(
      [node('busy', '2', '4Gi'), node('calm', '4', '8Gi')],
      [
        scheduled('busy', '3', '4Gi'),
        scheduled('busy', '1500m', '3Gi'),
        scheduled('busy', '8', '8Gi', 'Succeeded'),
        scheduled('calm', '1', '1Gi'),
      ],
    )
    expect(findings).toEqual([
      {
        name: 'busy',
        message: 'CPU limits 4.5 of 2.0 cores (225%), memory limits 7.0Gi of 4.0Gi (175%)',
        ref: { resourceType: 'nodes', name: 'busy' },
      },
    ])
  })
})

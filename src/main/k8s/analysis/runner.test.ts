import { mkdtempSync, rmSync } from 'node:fs'

import { tmpdir } from 'node:os'

import { join } from 'node:path'
import type { ConnectionInfo, ResourceQuery } from '@shared/ipc'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ANALYSIS_PLUGINS } from './plugins'

import { type AnalysisClusterAccess, AnalysisRunner } from './runner'

import { AnalysisRunStore } from './store'

let dir: string

const connection: ConnectionInfo = { contextName: 'ctx', server: 'https://example' }

const lists: Record<string, unknown[]> = {
  pods: [
    {
      metadata: { namespace: 'shop', name: 'web-1', labels: { app: 'web' } },
      spec: { containers: [{ name: 'c', envFrom: [{ configMapRef: { name: 'used-cm' } }] }] },
      status: { conditions: [{ type: 'Ready', status: 'True' }] },
    },
  ],
  services: [
    { metadata: { namespace: 'shop', name: 'web' }, spec: { selector: { app: 'web' } } },
    { metadata: { namespace: 'shop', name: 'ghost' }, spec: { selector: { app: 'ghost' } } },
  ],
  ingresses: [
    {
      metadata: { namespace: 'shop', name: 'web' },
      spec: { rules: [{ http: { paths: [{ backend: { service: { name: 'missing' } } }] } }] },
    },
  ],
  configmaps: [
    { metadata: { namespace: 'shop', name: 'used-cm' } },
    { metadata: { namespace: 'shop', name: 'orphan-cm' } },
  ],
  secrets: [{ metadata: { namespace: 'shop', name: 'orphan-sec' } }],
  deployments: [],
  statefulsets: [],
  daemonsets: [],
  replicasets: [],
  serviceaccounts: [],
  persistentvolumeclaims: [],
  persistentvolumes: [],
  nodes: [],
  poddisruptionbudgets: [],
  jobs: [],
  roles: [],
  clusterroles: [],
}

const fakeCluster = (connected = true): AnalysisClusterAccess => ({
  getConnection: () => (connected ? connection : null),
  listResources: (query: ResourceQuery) => Promise.resolve(lists[query.resourceType] ?? []),
  listTlsSecrets: () => Promise.resolve([]),
  listAllEvents: () => Promise.resolve([]),
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'analysis-runner-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('AnalysisRunner', () => {
  it('fails when no cluster is connected', async () => {
    const runner = new AnalysisRunner(
      fakeCluster(false),
      new AnalysisRunStore(join(dir, 'runs.json')),
    )
    await expect(runner.run()).rejects.toThrow('Not connected')
  })

  it('runs every plugin and persists the run under the connection context', async () => {
    const store = new AnalysisRunStore(join(dir, 'runs.json'))
    const runner = new AnalysisRunner(fakeCluster(), store)
    const run = await runner.run()

    expect(run.context).toBe('ctx')
    expect(run.id).toBeTruthy()
    expect(run.results.map((r) => r.pluginId)).toEqual(ANALYSIS_PLUGINS.map((p) => p.id))
    // Every result carries the severity of its plugin.
    expect(run.results.map((r) => r.severity)).toEqual(ANALYSIS_PLUGINS.map((p) => p.severity))

    const byId = Object.fromEntries(run.results.map((r) => [r.pluginId, r.findings]))
    expect(byId['services-without-pods'].map((f) => f.name)).toEqual(['ghost'])
    expect(byId['ingresses-without-service']).toHaveLength(1)
    expect(byId['unused-configmaps'].map((f) => f.name)).toEqual(['orphan-cm'])
    expect(byId['unused-secrets'].map((f) => f.name)).toEqual(['orphan-sec'])

    // Persisted: a fresh store over the same file sees the run.
    const reloaded = new AnalysisRunStore(join(dir, 'runs.json'))
    expect(reloaded.list('ctx').map((r) => r.id)).toEqual([run.id])
    expect(reloaded.get('ctx', run.id)?.results).toHaveLength(ANALYSIS_PLUGINS.length)
  })

  it('continues checks when one Kubernetes permission is unavailable', async () => {
    const cluster = fakeCluster()
    cluster.listResources = (query: ResourceQuery) => {
      if (query.resourceType === 'secrets') return Promise.reject(new Error('Forbidden'))
      return Promise.resolve(lists[query.resourceType] ?? [])
    }
    const run = await new AnalysisRunner(
      cluster,
      new AnalysisRunStore(join(dir, 'runs.json')),
    ).run()
    const byId = Object.fromEntries(run.results.map((result) => [result.pluginId, result]))

    expect(byId['services-without-pods'].findings.map((finding) => finding.name)).toEqual(['ghost'])
    expect(byId['unused-secrets']).toMatchObject({
      findings: [],
      unavailableReason: expect.stringContaining('Forbidden'),
    })
    expect(byId['unused-configmaps'].unavailableReason).toBeUndefined()
  })
})

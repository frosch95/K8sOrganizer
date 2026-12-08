import { randomUUID } from 'node:crypto'

import type { AnalysisRun, ConnectionInfo, ResourceQuery } from '@shared/ipc'

import { ANALYSIS_PLUGINS } from './plugins'

import type { AnalysisInput } from './rules'

import type { AnalysisRunStore } from './store'

/** The slice of the client manager the runner needs (kept minimal for tests). */
export interface AnalysisClusterAccess {
  getConnection: () => ConnectionInfo | null
  listResources: (query: ResourceQuery) => Promise<unknown[]>
  /** Full objects of all TLS secrets (type kubernetes.io/tls), for cert expiry. */
  listTlsSecrets: () => Promise<unknown[]>
  /** All cluster events, newest first. */
  listAllEvents: () => Promise<unknown[]>
}

/**
 * Runs all analysis plugins against the currently connected cluster and
 * persists the result in the run store. Triggered explicitly by the user
 * via IPC; never on its own.
 */
export class AnalysisRunner {
  constructor(
    private readonly cluster: AnalysisClusterAccess,
    private readonly store: AnalysisRunStore,
  ) {}

  async run(): Promise<AnalysisRun> {
    const connection = this.cluster.getConnection()
    if (!connection) throw new Error('Not connected to a cluster')

    const startedAt = new Date().toISOString()
    const start = Date.now()
    const loaders: Record<keyof AnalysisInput, () => Promise<unknown[]>> = {
      pods: () => this.cluster.listResources({ resourceType: 'pods' }),
      services: () => this.cluster.listResources({ resourceType: 'services' }),
      ingresses: () => this.cluster.listResources({ resourceType: 'ingresses' }),
      configmaps: () => this.cluster.listResources({ resourceType: 'configmaps' }),
      secrets: () => this.cluster.listResources({ resourceType: 'secrets' }),
      deployments: () => this.cluster.listResources({ resourceType: 'deployments' }),
      statefulsets: () => this.cluster.listResources({ resourceType: 'statefulsets' }),
      daemonsets: () => this.cluster.listResources({ resourceType: 'daemonsets' }),
      replicasets: () => this.cluster.listResources({ resourceType: 'replicasets' }),
      serviceaccounts: () => this.cluster.listResources({ resourceType: 'serviceaccounts' }),
      persistentvolumeclaims: () =>
        this.cluster.listResources({ resourceType: 'persistentvolumeclaims' }),
      persistentvolumes: () => this.cluster.listResources({ resourceType: 'persistentvolumes' }),
      nodes: () => this.cluster.listResources({ resourceType: 'nodes' }),
      poddisruptionbudgets: () =>
        this.cluster.listResources({ resourceType: 'poddisruptionbudgets' }),
      jobs: () => this.cluster.listResources({ resourceType: 'jobs' }),
      roles: () => this.cluster.listResources({ resourceType: 'roles' }),
      clusterroles: () => this.cluster.listResources({ resourceType: 'clusterroles' }),
      cronjobs: () => this.cluster.listResources({ resourceType: 'cronjobs' }),
      networkpolicies: () => this.cluster.listResources({ resourceType: 'networkpolicies' }),
      rolebindings: () => this.cluster.listResources({ resourceType: 'rolebindings' }),
      clusterrolebindings: () =>
        this.cluster.listResources({ resourceType: 'clusterrolebindings' }),
      horizontalpodautoscalers: () =>
        this.cluster.listResources({ resourceType: 'horizontalpodautoscalers' }),
      resourcequotas: () => this.cluster.listResources({ resourceType: 'resourcequotas' }),
      tlsSecrets: () => this.cluster.listTlsSecrets(),
      events: () => this.cluster.listAllEvents(),
    }
    const inputKeys = Object.keys(loaders) as (keyof AnalysisInput)[]
    const settled = await Promise.allSettled(inputKeys.map((key) => loaders[key]()))
    const input: AnalysisInput = {
      pods: [],
      services: [],
      ingresses: [],
      configmaps: [],
      secrets: [],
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
      cronjobs: [],
      networkpolicies: [],
      rolebindings: [],
      clusterrolebindings: [],
      horizontalpodautoscalers: [],
      resourcequotas: [],
      tlsSecrets: [],
      events: [],
    }
    const inputErrors = new Map<keyof AnalysisInput, string>()
    settled.forEach((result, index) => {
      const key = inputKeys[index]
      if (result.status === 'fulfilled') input[key] = result.value
      else inputErrors.set(key, errorMessage(result.reason))
    })

    const results = ANALYSIS_PLUGINS.map((plugin) => {
      const unavailableInputs = plugin.inputs.filter((key) => inputErrors.has(key))
      if (unavailableInputs.length > 0) {
        return {
          pluginId: plugin.id,
          severity: plugin.severity,
          findings: [],
          unavailableReason: unavailableInputs
            .map((key) => `${key}: ${inputErrors.get(key)}`)
            .join('; '),
        }
      }
      try {
        return {
          pluginId: plugin.id,
          severity: plugin.severity,
          findings: plugin.analyze(input),
        }
      } catch (error) {
        return {
          pluginId: plugin.id,
          severity: plugin.severity,
          findings: [],
          unavailableReason: `Check failed: ${errorMessage(error)}`,
        }
      }
    })
    const run: AnalysisRun = {
      id: randomUUID(),
      context: connection.contextName,
      startedAt,
      durationMs: Date.now() - start,
      results,
    }
    this.store.save(run)
    return run
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

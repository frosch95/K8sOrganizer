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

    // One cluster-wide list per input type; ConfigMaps/Secrets come back
    // metadata-only, which is all the rules need.
    const [
      pods,
      services,
      ingresses,
      configmaps,
      secrets,
      deployments,
      statefulsets,
      daemonsets,
      replicasets,
      serviceaccounts,
      persistentvolumeclaims,
      persistentvolumes,
      nodes,
      poddisruptionbudgets,
      jobs,
      roles,
      clusterroles,
      tlsSecrets,
      events,
    ] = await Promise.all([
      this.cluster.listResources({ resourceType: 'pods' }),
      this.cluster.listResources({ resourceType: 'services' }),
      this.cluster.listResources({ resourceType: 'ingresses' }),
      this.cluster.listResources({ resourceType: 'configmaps' }),
      this.cluster.listResources({ resourceType: 'secrets' }),
      this.cluster.listResources({ resourceType: 'deployments' }),
      this.cluster.listResources({ resourceType: 'statefulsets' }),
      this.cluster.listResources({ resourceType: 'daemonsets' }),
      this.cluster.listResources({ resourceType: 'replicasets' }),
      this.cluster.listResources({ resourceType: 'serviceaccounts' }),
      this.cluster.listResources({ resourceType: 'persistentvolumeclaims' }),
      this.cluster.listResources({ resourceType: 'persistentvolumes' }),
      this.cluster.listResources({ resourceType: 'nodes' }),
      this.cluster.listResources({ resourceType: 'poddisruptionbudgets' }),
      this.cluster.listResources({ resourceType: 'jobs' }),
      this.cluster.listResources({ resourceType: 'roles' }),
      this.cluster.listResources({ resourceType: 'clusterroles' }),
      this.cluster.listTlsSecrets(),
      this.cluster.listAllEvents(),
    ])
    const input: AnalysisInput = {
      pods,
      services,
      ingresses,
      configmaps,
      secrets,
      deployments,
      statefulsets,
      daemonsets,
      replicasets,
      serviceaccounts,
      persistentvolumeclaims,
      persistentvolumes,
      nodes,
      poddisruptionbudgets,
      jobs,
      roles,
      clusterroles,
      tlsSecrets,
      events,
    }

    const startedAt = new Date().toISOString()
    const start = Date.now()
    const results = ANALYSIS_PLUGINS.map((plugin) => ({
      pluginId: plugin.id,
      severity: plugin.severity,
      findings: plugin.analyze(input),
    }))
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

import https from 'node:https'
import net from 'node:net'
import { PassThrough, Writable } from 'node:stream'
import {
  ApiextensionsV1Api,
  AppsV1Api,
  AutoscalingV2Api,
  BatchV1Api,
  CertificatesV1Api,
  CoreV1Api,
  CustomObjectsApi,
  Exec,
  KubeConfig,
  NetworkingV1Api,
  PolicyV1Api,
  RbacAuthorizationV1Api,
  StorageV1Api,
  VersionApi,
} from '@kubernetes/client-node'
import { PortForward } from '@kubernetes/client-node/dist/portforward.js'
import { formatCrKey, isCrKey, parseCrKey } from '@shared/cr'
import type {
  ConnectionInfo,
  KubeContextInfo,
  NamespaceContentCount,
  NamespaceStats,
  PortForwardInfo,
  ResourcePatch,
  ResourceQuery,
  ResourcesChangedPayload,
  ResourceType,
} from '@shared/ipc'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { isAccessDenied } from './api-error'
import { type ApiResourceInfo, findApiResource, splitApiVersion } from './discovery'
import { HelmManager } from './helm'
import { createWatchFn, type ManagedWatch, startManagedWatch } from './managed-watch'
import { type ListPage, type ListResult, listAllPages, type PageParams } from './paging'

/** listAllPages for the generated clients, whose list results are page-shaped. */
const paged = <T>(fetchPage: (params: PageParams) => Promise<ListPage<T>>): Promise<ListResult> =>
  listAllPages(fetchPage)

interface ExecSession {
  ws?: Awaited<ReturnType<Exec['exec']>>
  stdin: PassThrough
}

interface PortForwardSession {
  server: net.Server
  connections: Set<net.Socket>
  info: PortForwardInfo
}

type WatchCallback = (payload: ResourcesChangedPayload) => void
type ConnectionCallback = (info: ConnectionInfo | null) => void

/**
 * Owns the kubeconfig and the active cluster connection.
 * Runs in the main process; the renderer talks to it over IPC.
 */
export class K8sClientManager {
  private kc = new KubeConfig()
  private core?: CoreV1Api
  private apps?: AppsV1Api
  private batch?: BatchV1Api
  private networking?: NetworkingV1Api
  private storage?: StorageV1Api
  private rbac?: RbacAuthorizationV1Api
  private autoscaling?: AutoscalingV2Api
  private policy?: PolicyV1Api
  private apiextensions?: ApiextensionsV1Api
  private certificates?: CertificatesV1Api
  private custom?: CustomObjectsApi
  /** Cache of CRD scopes, keyed by "<plural>.<group>". */
  /** Discovery result per apiVersion, cleared on (dis)connect. */
  private apiResources = new Map<string, Promise<ApiResourceInfo[]>>()
  private connection: ConnectionInfo | null = null
  private watches = new Map<string, ManagedWatch>()
  private inflightLists = new Map<string, Promise<ListResult>>()
  private logStreams = new Map<string, () => void>()
  private execSessions = new Map<string, ExecSession>()
  private portForwards = new Map<string, PortForwardSession>()
  private helm?: HelmManager
  private onConnectionChanged: ConnectionCallback | null = null
  private onPortForwardsChanged: ((forwards: PortForwardInfo[]) => void) | null = null

  loadKubeConfig(path?: string): void {
    if (path) {
      this.kc.loadFromFile(path)
    } else {
      this.kc.loadFromDefault()
    }
  }

  listContexts(): KubeContextInfo[] {
    return this.kc.getContexts().map((ctx) => ({
      name: ctx.name,
      cluster: ctx.cluster,
      user: ctx.user,
      current: ctx.name === this.kc.getCurrentContext(),
    }))
  }

  getConnection(): ConnectionInfo | null {
    return this.connection
  }

  onConnection(callback: ConnectionCallback): void {
    this.onConnectionChanged = callback
  }

  /** Called with the full list whenever a port forward starts or stops. */
  onPortForwards(callback: (forwards: PortForwardInfo[]) => void): void {
    this.onPortForwardsChanged = callback
  }

  /** All active port forwards, across every cluster. */
  listPortForwards(): PortForwardInfo[] {
    return [...this.portForwards.values()].map((s) => s.info)
  }

  private notifyPortForwards(): void {
    this.onPortForwardsChanged?.(this.listPortForwards())
  }

  /**
   * A KubeConfig fixed to the current context. Long-lived sessions (port
   * forwards) use it so that selecting another cluster later does not
   * redirect their new connections to that cluster's API server.
   */
  private pinnedKubeConfig(): KubeConfig {
    const kc = new KubeConfig()
    kc.loadFromOptions({
      clusters: this.kc.getClusters(),
      users: this.kc.getUsers(),
      contexts: this.kc.getContexts(),
      currentContext: this.kc.getCurrentContext(),
    })
    return kc
  }

  async connect(contextName: string): Promise<ConnectionInfo> {
    const ctx = this.kc.getContextObject(contextName)
    if (!ctx) {
      throw new Error(`Context not found in kubeconfig: ${contextName}`)
    }
    // Watches belong to the previous cluster: stop them before switching so
    // none of them delivers another snapshot (the renderer restarts its
    // watches for the new connection). Port forwards are pinned to their own
    // cluster and keep running.
    this.stopAllWatches()
    this.helm?.stopWatch()
    this.kc.setCurrentContext(contextName)
    this.core = this.kc.makeApiClient(CoreV1Api)
    this.apps = this.kc.makeApiClient(AppsV1Api)
    this.batch = this.kc.makeApiClient(BatchV1Api)
    this.networking = this.kc.makeApiClient(NetworkingV1Api)
    this.storage = this.kc.makeApiClient(StorageV1Api)
    this.rbac = this.kc.makeApiClient(RbacAuthorizationV1Api)
    this.autoscaling = this.kc.makeApiClient(AutoscalingV2Api)
    this.policy = this.kc.makeApiClient(PolicyV1Api)
    this.apiextensions = this.kc.makeApiClient(ApiextensionsV1Api)
    this.certificates = this.kc.makeApiClient(CertificatesV1Api)
    this.custom = this.kc.makeApiClient(CustomObjectsApi)
    this.apiResources.clear()
    this.inflightLists.clear()
    this.helm = new HelmManager(this.kc)

    let version: string | undefined
    try {
      const versionApi = this.kc.makeApiClient(VersionApi)
      const v = await versionApi.getCode()
      version = v.gitVersion
    } catch {
      version = undefined
    }

    this.connection = {
      contextName,
      server: this.kc.getCurrentCluster()?.server ?? '',
      version,
    }
    this.onConnectionChanged?.(this.connection)
    return this.connection
  }

  disconnect(): void {
    this.stopAllWatches()
    for (const streamId of [...this.logStreams.keys()]) this.stopLogs(streamId)
    for (const streamId of [...this.execSessions.keys()]) this.stopExec(streamId)
    for (const streamId of [...this.portForwards.keys()]) this.stopPortForward(streamId)
    this.core = undefined
    this.apps = undefined
    this.batch = undefined
    this.networking = undefined
    this.storage = undefined
    this.rbac = undefined
    this.autoscaling = undefined
    this.policy = undefined
    this.apiextensions = undefined
    this.certificates = undefined
    this.custom = undefined
    this.apiResources.clear()
    this.inflightLists.clear()
    this.helm?.stopWatch()
    this.helm = undefined
    this.connection = null
    this.onConnectionChanged?.(null)
  }

  private requireCore(): CoreV1Api {
    if (!this.core) throw new Error('Not connected to a cluster')
    return this.core
  }

  private requireApps(): AppsV1Api {
    if (!this.apps) throw new Error('Not connected to a cluster')
    return this.apps
  }

  private requireBatch(): BatchV1Api {
    if (!this.batch) throw new Error('Not connected to a cluster')
    return this.batch
  }

  private requireNetworking(): NetworkingV1Api {
    if (!this.networking) throw new Error('Not connected to a cluster')
    return this.networking
  }

  private requireStorage(): StorageV1Api {
    if (!this.storage) throw new Error('Not connected to a cluster')
    return this.storage
  }

  private requireRbac(): RbacAuthorizationV1Api {
    if (!this.rbac) throw new Error('Not connected to a cluster')
    return this.rbac
  }

  private requireAutoscaling(): AutoscalingV2Api {
    if (!this.autoscaling) throw new Error('Not connected to a cluster')
    return this.autoscaling
  }

  private requirePolicy(): PolicyV1Api {
    if (!this.policy) throw new Error('Not connected to a cluster')
    return this.policy
  }

  private requireApiextensions(): ApiextensionsV1Api {
    if (!this.apiextensions) throw new Error('Not connected to a cluster')
    return this.apiextensions
  }

  private requireCertificates(): CertificatesV1Api {
    if (!this.certificates) throw new Error('Not connected to a cluster')
    return this.certificates
  }

  private requireCustom(): CustomObjectsApi {
    if (!this.custom) throw new Error('Not connected to a cluster')
    return this.custom
  }

  /** Resources served by a group/version, via API discovery; cached per connection. */
  private discoverResources(group: string, version: string): Promise<ApiResourceInfo[]> {
    const key = group ? `${group}/${version}` : version
    const cached = this.apiResources.get(key)
    if (cached) return cached
    const request = (
      group
        ? this.requireCustom().getAPIResources({ group, version })
        : this.requireCore().getAPIResources()
    ).then((list) =>
      (list.resources ?? []).map((r) => ({ name: r.name, kind: r.kind, namespaced: r.namespaced })),
    )
    // A failed lookup is not cached, so the next attempt asks again.
    request.catch(() => {
      if (this.apiResources.get(key) === request) this.apiResources.delete(key)
    })
    this.apiResources.set(key, request)
    return request
  }

  /** A custom resource type's discovery entry (plural, kind, scope). */
  private async customResourceInfo(
    group: string,
    version: string,
    plural: string,
  ): Promise<ApiResourceInfo> {
    const info = findApiResource(await this.discoverResources(group, version), { plural })
    if (!info) throw new Error(`The cluster does not serve ${plural} in ${group}/${version}`)
    return info
  }

  /** Scope ("Namespaced" | "Cluster") of a custom resource type. */
  private async crdScopeOf(group: string, version: string, plural: string): Promise<string> {
    const info = await this.customResourceInfo(group, version, plural)
    return info.namespaced ? 'Namespaced' : 'Cluster'
  }

  /** Lists a custom resource type given as cr:<group>/<version>/<plural>. */
  private async listCustom(resourceType: string, namespace?: string): Promise<ListResult> {
    const { group, version, plural } = parseCrKey(resourceType)
    const custom = this.requireCustom()
    const scope = await this.crdScopeOf(group, version, plural)
    if (scope === 'Cluster') {
      return paged((p) => custom.listClusterCustomObject({ group, version, plural, ...p }))
    }
    return namespace
      ? paged((p) => custom.listNamespacedCustomObject({ group, version, plural, namespace, ...p }))
      : paged((p) =>
          custom.listCustomObjectForAllNamespaces({ group, version, resourcePlural: plural, ...p }),
        )
  }

  /**
   * Lists a collection as PartialObjectMetadataList (metadata only, no data
   * or spec), paged. The generated clients cannot request this
   * representation, so the request is made directly.
   */
  private async listMetadataOnly(path: string): Promise<ListResult> {
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')
    return listAllPages(async ({ limit, _continue }) => {
      const url = new URL(path, cluster.server)
      url.searchParams.set('limit', String(limit))
      if (_continue) url.searchParams.set('continue', _continue)
      const options: https.RequestOptions = {
        method: 'GET',
        headers: {
          Accept:
            'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1,application/json',
        },
      }
      await this.kc.applyToHTTPSOptions(options)
      const body = await new Promise<string>((resolve, reject) => {
        const req = https.request(url, options, (res) => {
          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('error', reject)
          res.on('end', () => {
            if (!res.complete) {
              reject(new Error(`List ${path} was cut off before the response completed`))
              return
            }
            const text = Buffer.concat(chunks).toString('utf8')
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(`List ${path} failed (${res.statusCode}): ${text}`))
            } else {
              resolve(text)
            }
          })
        })
        req.on('error', reject)
        req.end()
      })
      return JSON.parse(body) as ListPage<unknown>
    })
  }

  private async readCustom(
    resourceType: string,
    namespace: string | undefined,
    name: string,
  ): Promise<unknown> {
    const { group, version, plural } = parseCrKey(resourceType)
    const custom = this.requireCustom()
    const scope = await this.crdScopeOf(group, version, plural)
    if (scope === 'Cluster') {
      return await custom.getClusterCustomObject({ group, version, plural, name })
    }
    return await custom.getNamespacedCustomObject({
      group,
      version,
      plural,
      namespace: namespace ?? 'default',
      name,
    })
  }

  private async deleteCustom(
    resourceType: string,
    namespace: string | undefined,
    name: string,
  ): Promise<void> {
    const { group, version, plural } = parseCrKey(resourceType)
    const custom = this.requireCustom()
    const scope = await this.crdScopeOf(group, version, plural)
    if (scope === 'Cluster') {
      await custom.deleteClusterCustomObject({ group, version, plural, name })
      return
    }
    await custom.deleteNamespacedCustomObject({
      group,
      version,
      plural,
      namespace: namespace ?? 'default',
      name,
    })
  }

  /** Kind of a custom resource type (for the events field selector). */
  private async customKindOf(resourceType: string): Promise<string> {
    const { group, version, plural } = parseCrKey(resourceType)
    return (await this.customResourceInfo(group, version, plural)).kind
  }

  /** Helm release access (read via API, mutations via helm CLI). */
  helmManager(): HelmManager {
    if (!this.helm) throw new Error('Not connected to a cluster')
    return this.helm
  }

  async listNamespaces(): Promise<string[]> {
    const res = await this.requireCore().listNamespace()
    return (res.items ?? [])
      .map((ns) => ns.metadata?.name ?? '')
      .filter(Boolean)
      .sort()
  }

  /**
   * Object counts per kind inside a namespace, for the delete confirmation.
   * Kinds without any objects are omitted; types the user may not list
   * (RBAC) are skipped.
   */
  async countNamespaceContents(namespace: string): Promise<NamespaceContentCount[]> {
    const counts: NamespaceContentCount[] = []
    const collect = async (resourceType: string, kind: string) => {
      try {
        const list = await this.fetchList({ resourceType: resourceType as ResourceType, namespace })
        if (list.items.length > 0) counts.push({ kind, resourceType, count: list.items.length })
      } catch (err) {
        if (!isAccessDenied(err)) throw err
      }
    }
    const customResources = (async () => {
      let crds: unknown[]
      try {
        crds = await this.listResources({ resourceType: 'customresourcedefinitions' })
      } catch (err) {
        if (isAccessDenied(err)) return
        throw err
      }
      interface CrdSpec {
        scope?: string
        group?: string
        names?: { plural?: string; kind?: string }
        versions?: { name?: string; storage?: boolean }[]
      }
      await Promise.all(
        crds.map(async (crd) => {
          const spec = (crd as { spec?: CrdSpec }).spec
          if (!spec?.scope || spec.scope !== 'Namespaced') return
          const version = spec.versions?.find((v) => v.storage)?.name ?? spec.versions?.[0]?.name
          if (!version || !spec.group || !spec.names?.plural || !spec.names?.kind) return
          await collect(formatCrKey(spec.group, version, spec.names.plural), spec.names.kind)
        }),
      )
    })()
    await Promise.all([
      ...NAMESPACED_RESOURCE_TYPES.map((resourceType) =>
        collect(resourceType, RESOURCE_TYPE_TO_KIND[resourceType]),
      ),
      customResources,
    ])
    return counts.sort((a, b) => a.kind.localeCompare(b.kind))
  }

  /**
   * Object and pod totals per namespace, for the namespaces table columns.
   * One cluster-wide list per namespaced type (instead of one list per
   * namespace and type, as countNamespaceContents does); types the user may
   * not list (RBAC) are skipped. Namespaces without any objects are absent
   * from the result and count as zero in the table.
   */
  async listNamespaceStats(): Promise<Record<string, NamespaceStats>> {
    const stats: Record<string, NamespaceStats> = {}
    const bump = (namespace: string, field: keyof NamespaceStats) => {
      let entry = stats[namespace]
      if (!entry) {
        entry = { objects: 0, pods: 0 }
        stats[namespace] = entry
      }
      entry[field] += 1
    }
    const collect = async (resourceType: string) => {
      try {
        const list = await this.fetchList({ resourceType: resourceType as ResourceType })
        for (const item of list.items) {
          const ns = (item as { metadata?: { namespace?: string } }).metadata?.namespace
          if (!ns) continue
          bump(ns, 'objects')
          if (resourceType === 'pods') bump(ns, 'pods')
        }
      } catch (err) {
        if (!isAccessDenied(err)) throw err
      }
    }
    const customResources = (async () => {
      let crds: unknown[]
      try {
        crds = await this.listResources({ resourceType: 'customresourcedefinitions' })
      } catch (err) {
        if (isAccessDenied(err)) return
        throw err
      }
      interface CrdSpec {
        scope?: string
        group?: string
        names?: { plural?: string }
        versions?: { name?: string; storage?: boolean }[]
      }
      await Promise.all(
        crds.map(async (crd) => {
          const spec = (crd as { spec?: CrdSpec }).spec
          if (spec?.scope !== 'Namespaced') return
          const version = spec.versions?.find((v) => v.storage)?.name ?? spec.versions?.[0]?.name
          if (!version || !spec.group || !spec.names?.plural) return
          await collect(formatCrKey(spec.group, version, spec.names.plural))
        }),
      )
    })()
    await Promise.all([
      ...NAMESPACED_RESOURCE_TYPES.map((resourceType) => collect(resourceType)),
      customResources,
    ])
    return stats
  }

  async listResources(query: ResourceQuery): Promise<unknown[]> {
    return (await this.listResourcesWithVersion(query)).items
  }

  /**
   * Full objects of all secrets of type kubernetes.io/tls (field selector on
   * type), used by the analysis to check certificate expiry. Unlike the
   * metadata-only secret lists, these carry data['tls.crt'].
   */
  async listTlsSecrets(): Promise<unknown[]> {
    const res = await this.requireCore().listSecretForAllNamespaces({
      fieldSelector: 'type=kubernetes.io/tls',
    })
    return res.items ?? []
  }

  /** All events in the cluster, newest first (input for the analysis). */
  async listAllEvents(): Promise<unknown[]> {
    const res = await this.requireCore().listEventForAllNamespaces()
    const timeOf = (e: unknown) => {
      const ev = e as { lastTimestamp?: string; eventTime?: string }
      return new Date(ev.lastTimestamp ?? ev.eventTime ?? 0).getTime()
    }
    return (res.items ?? []).sort((a, b) => timeOf(b) - timeOf(a))
  }

  /**
   * Installed CRDs for the sidebar's custom-resource entries. Listing CRDs
   * needs cluster-wide read access, which many users don't have (e.g. Azure
   * RBAC limited to namespaces); then there are simply no entries to show.
   */
  async listCrdsForNavigation(): Promise<unknown[]> {
    try {
      return await this.listResources({ resourceType: 'customresourcedefinitions' })
    } catch (err) {
      if (isAccessDenied(err)) return []
      throw err
    }
  }

  /**
   * Full list plus its resourceVersion (the starting point for a watch).
   * Concurrent calls for the same query share one request: opening a view
   * triggers both the renderer's initial fetch and the watch's initial list.
   */
  listResourcesWithVersion(query: ResourceQuery): Promise<ListResult> {
    const key = this.watchKey(query)
    const pending = this.inflightLists.get(key)
    if (pending) return pending
    const request = this.fetchList(query).finally(() => {
      if (this.inflightLists.get(key) === request) this.inflightLists.delete(key)
    })
    this.inflightLists.set(key, request)
    return request
  }

  private async fetchList(query: ResourceQuery): Promise<ListResult> {
    const { resourceType, namespace } = query
    switch (resourceType) {
      case 'pods':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedPod({ namespace, ...p }))
          : paged((p) => this.requireCore().listPodForAllNamespaces(p))
      case 'namespaces':
        return paged((p) => this.requireCore().listNamespace(p))
      case 'nodes':
        return paged((p) => this.requireCore().listNode(p))
      case 'services':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedService({ namespace, ...p }))
          : paged((p) => this.requireCore().listServiceForAllNamespaces(p))
      // The tables show only metadata for these, while the payloads (Helm
      // release secrets, large configs) can run to many MB: list metadata
      // only. Analysis can identify managed service-account-token Secrets
      // through the standard metadata annotation without reading payloads.
      // The detail view reads the full object via getResource.
      case 'configmaps':
      case 'secrets':
        return this.listMetadataOnly(this.watchPath(query))
      case 'persistentvolumeclaims':
        return namespace
          ? paged((p) =>
              this.requireCore().listNamespacedPersistentVolumeClaim({ namespace, ...p }),
            )
          : paged((p) => this.requireCore().listPersistentVolumeClaimForAllNamespaces(p))
      case 'deployments':
        return namespace
          ? paged((p) => this.requireApps().listNamespacedDeployment({ namespace, ...p }))
          : paged((p) => this.requireApps().listDeploymentForAllNamespaces(p))
      case 'replicasets':
        return namespace
          ? paged((p) => this.requireApps().listNamespacedReplicaSet({ namespace, ...p }))
          : paged((p) => this.requireApps().listReplicaSetForAllNamespaces(p))
      case 'daemonsets':
        return namespace
          ? paged((p) => this.requireApps().listNamespacedDaemonSet({ namespace, ...p }))
          : paged((p) => this.requireApps().listDaemonSetForAllNamespaces(p))
      case 'statefulsets':
        return namespace
          ? paged((p) => this.requireApps().listNamespacedStatefulSet({ namespace, ...p }))
          : paged((p) => this.requireApps().listStatefulSetForAllNamespaces(p))
      case 'jobs':
        return namespace
          ? paged((p) => this.requireBatch().listNamespacedJob({ namespace, ...p }))
          : paged((p) => this.requireBatch().listJobForAllNamespaces(p))
      case 'cronjobs':
        return namespace
          ? paged((p) => this.requireBatch().listNamespacedCronJob({ namespace, ...p }))
          : paged((p) => this.requireBatch().listCronJobForAllNamespaces(p))
      case 'replicationcontrollers':
        return namespace
          ? paged((p) =>
              this.requireCore().listNamespacedReplicationController({ namespace, ...p }),
            )
          : paged((p) => this.requireCore().listReplicationControllerForAllNamespaces(p))
      case 'ingresses':
        return namespace
          ? paged((p) => this.requireNetworking().listNamespacedIngress({ namespace, ...p }))
          : paged((p) => this.requireNetworking().listIngressForAllNamespaces(p))
      case 'networkpolicies':
        return namespace
          ? paged((p) => this.requireNetworking().listNamespacedNetworkPolicy({ namespace, ...p }))
          : paged((p) => this.requireNetworking().listNetworkPolicyForAllNamespaces(p))
      case 'endpoints':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedEndpoints({ namespace, ...p }))
          : paged((p) => this.requireCore().listEndpointsForAllNamespaces(p))
      case 'serviceaccounts':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedServiceAccount({ namespace, ...p }))
          : paged((p) => this.requireCore().listServiceAccountForAllNamespaces(p))
      case 'persistentvolumes':
        return paged((p) => this.requireCore().listPersistentVolume(p))
      case 'storageclasses':
        return paged((p) => this.requireStorage().listStorageClass(p))
      case 'resourcequotas':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedResourceQuota({ namespace, ...p }))
          : paged((p) => this.requireCore().listResourceQuotaForAllNamespaces(p))
      case 'limitranges':
        return namespace
          ? paged((p) => this.requireCore().listNamespacedLimitRange({ namespace, ...p }))
          : paged((p) => this.requireCore().listLimitRangeForAllNamespaces(p))
      case 'roles':
        return namespace
          ? paged((p) => this.requireRbac().listNamespacedRole({ namespace, ...p }))
          : paged((p) => this.requireRbac().listRoleForAllNamespaces(p))
      case 'rolebindings':
        return namespace
          ? paged((p) => this.requireRbac().listNamespacedRoleBinding({ namespace, ...p }))
          : paged((p) => this.requireRbac().listRoleBindingForAllNamespaces(p))
      case 'clusterroles':
        return paged((p) => this.requireRbac().listClusterRole(p))
      case 'clusterrolebindings':
        return paged((p) => this.requireRbac().listClusterRoleBinding(p))
      case 'horizontalpodautoscalers':
        return namespace
          ? paged((p) =>
              this.requireAutoscaling().listNamespacedHorizontalPodAutoscaler({ namespace, ...p }),
            )
          : paged((p) => this.requireAutoscaling().listHorizontalPodAutoscalerForAllNamespaces(p))
      case 'poddisruptionbudgets':
        return namespace
          ? paged((p) =>
              this.requirePolicy().listNamespacedPodDisruptionBudget({ namespace, ...p }),
            )
          : paged((p) => this.requirePolicy().listPodDisruptionBudgetForAllNamespaces(p))
      case 'customresourcedefinitions':
        return paged((p) => this.requireApiextensions().listCustomResourceDefinition(p))
      case 'certificatesigningrequests':
        return paged((p) => this.requireCertificates().listCertificateSigningRequest(p))
      default:
        if (isCrKey(resourceType)) return await this.listCustom(resourceType, namespace)
        throw new Error(`Unsupported resource type: ${resourceType}`)
    }
  }

  async getResource(ref: {
    resourceType: ResourceType
    namespace?: string
    name: string
  }): Promise<unknown> {
    const { resourceType, namespace, name } = ref
    switch (resourceType) {
      case 'pods':
        return await this.requireCore().readNamespacedPod({
          name,
          namespace: namespace ?? 'default',
        })
      case 'namespaces':
        return await this.requireCore().readNamespace({ name })
      case 'nodes':
        return await this.requireCore().readNode({ name })
      case 'services':
        return await this.requireCore().readNamespacedService({
          name,
          namespace: namespace ?? 'default',
        })
      case 'configmaps':
        return await this.requireCore().readNamespacedConfigMap({
          name,
          namespace: namespace ?? 'default',
        })
      case 'secrets':
        return await this.requireCore().readNamespacedSecret({
          name,
          namespace: namespace ?? 'default',
        })
      case 'persistentvolumeclaims':
        return await this.requireCore().readNamespacedPersistentVolumeClaim({
          name,
          namespace: namespace ?? 'default',
        })
      case 'deployments':
        return await this.requireApps().readNamespacedDeployment({
          name,
          namespace: namespace ?? 'default',
        })
      case 'replicasets':
        return await this.requireApps().readNamespacedReplicaSet({
          name,
          namespace: namespace ?? 'default',
        })
      case 'daemonsets':
        return await this.requireApps().readNamespacedDaemonSet({
          name,
          namespace: namespace ?? 'default',
        })
      case 'statefulsets':
        return await this.requireApps().readNamespacedStatefulSet({
          name,
          namespace: namespace ?? 'default',
        })
      case 'jobs':
        return await this.requireBatch().readNamespacedJob({
          name,
          namespace: namespace ?? 'default',
        })
      case 'cronjobs':
        return await this.requireBatch().readNamespacedCronJob({
          name,
          namespace: namespace ?? 'default',
        })
      case 'replicationcontrollers':
        return await this.requireCore().readNamespacedReplicationController({
          name,
          namespace: namespace ?? 'default',
        })
      case 'ingresses':
        return await this.requireNetworking().readNamespacedIngress({
          name,
          namespace: namespace ?? 'default',
        })
      case 'networkpolicies':
        return await this.requireNetworking().readNamespacedNetworkPolicy({
          name,
          namespace: namespace ?? 'default',
        })
      case 'endpoints':
        return await this.requireCore().readNamespacedEndpoints({
          name,
          namespace: namespace ?? 'default',
        })
      case 'serviceaccounts':
        return await this.requireCore().readNamespacedServiceAccount({
          name,
          namespace: namespace ?? 'default',
        })
      case 'persistentvolumes':
        return await this.requireCore().readPersistentVolume({ name })
      case 'storageclasses':
        return await this.requireStorage().readStorageClass({ name })
      case 'resourcequotas':
        return await this.requireCore().readNamespacedResourceQuota({
          name,
          namespace: namespace ?? 'default',
        })
      case 'limitranges':
        return await this.requireCore().readNamespacedLimitRange({
          name,
          namespace: namespace ?? 'default',
        })
      case 'roles':
        return await this.requireRbac().readNamespacedRole({
          name,
          namespace: namespace ?? 'default',
        })
      case 'rolebindings':
        return await this.requireRbac().readNamespacedRoleBinding({
          name,
          namespace: namespace ?? 'default',
        })
      case 'clusterroles':
        return await this.requireRbac().readClusterRole({ name })
      case 'clusterrolebindings':
        return await this.requireRbac().readClusterRoleBinding({ name })
      case 'horizontalpodautoscalers':
        return await this.requireAutoscaling().readNamespacedHorizontalPodAutoscaler({
          name,
          namespace: namespace ?? 'default',
        })
      case 'poddisruptionbudgets':
        return await this.requirePolicy().readNamespacedPodDisruptionBudget({
          name,
          namespace: namespace ?? 'default',
        })
      case 'customresourcedefinitions':
        return await this.requireApiextensions().readCustomResourceDefinition({ name })
      case 'certificatesigningrequests':
        return await this.requireCertificates().readCertificateSigningRequest({ name })
      default:
        if (isCrKey(resourceType)) return await this.readCustom(resourceType, namespace, name)
        throw new Error(`Unsupported resource type: ${resourceType}`)
    }
  }

  /**
   * Events (core/v1) involving the given resource, newest first.
   * Uses a field selector on involvedObject so the API does the filtering.
   */
  async listEvents(ref: {
    resourceType: ResourceType
    namespace?: string
    name: string
  }): Promise<unknown[]> {
    const kind = isCrKey(ref.resourceType)
      ? await this.customKindOf(ref.resourceType)
      : RESOURCE_TYPE_TO_KIND[ref.resourceType]
    if (!kind) throw new Error(`Events not supported for: ${ref.resourceType}`)
    const namespace = ref.namespace ?? 'default'
    const res = await this.requireCore().listNamespacedEvent({
      namespace,
      fieldSelector: `involvedObject.name=${ref.name},involvedObject.kind=${kind}`,
    })
    const timeOf = (e: unknown) => {
      const ev = e as { lastTimestamp?: string; eventTime?: string }
      return new Date(ev.lastTimestamp ?? ev.eventTime ?? 0).getTime()
    }
    return (res.items ?? []).sort((a, b) => timeOf(b) - timeOf(a))
  }

  async deleteResource(ref: {
    resourceType: ResourceType
    namespace?: string
    name: string
  }): Promise<void> {
    const { resourceType, namespace, name } = ref
    switch (resourceType) {
      case 'pods':
        await this.requireCore().deleteNamespacedPod({ name, namespace: namespace ?? 'default' })
        return
      case 'services':
        await this.requireCore().deleteNamespacedService({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'configmaps':
        await this.requireCore().deleteNamespacedConfigMap({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'secrets':
        await this.requireCore().deleteNamespacedSecret({ name, namespace: namespace ?? 'default' })
        return
      case 'deployments':
        await this.requireApps().deleteNamespacedDeployment({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'replicasets':
        await this.requireApps().deleteNamespacedReplicaSet({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'daemonsets':
        await this.requireApps().deleteNamespacedDaemonSet({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'statefulsets':
        await this.requireApps().deleteNamespacedStatefulSet({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'jobs':
        await this.requireBatch().deleteNamespacedJob({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'cronjobs':
        await this.requireBatch().deleteNamespacedCronJob({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'replicationcontrollers':
        await this.requireCore().deleteNamespacedReplicationController({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'ingresses':
        await this.requireNetworking().deleteNamespacedIngress({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'networkpolicies':
        await this.requireNetworking().deleteNamespacedNetworkPolicy({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'endpoints':
        await this.requireCore().deleteNamespacedEndpoints({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'serviceaccounts':
        await this.requireCore().deleteNamespacedServiceAccount({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'persistentvolumes':
        await this.requireCore().deletePersistentVolume({ name })
        return
      case 'storageclasses':
        await this.requireStorage().deleteStorageClass({ name })
        return
      case 'resourcequotas':
        await this.requireCore().deleteNamespacedResourceQuota({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'limitranges':
        await this.requireCore().deleteNamespacedLimitRange({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'roles':
        await this.requireRbac().deleteNamespacedRole({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'rolebindings':
        await this.requireRbac().deleteNamespacedRoleBinding({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'clusterroles':
        await this.requireRbac().deleteClusterRole({ name })
        return
      case 'clusterrolebindings':
        await this.requireRbac().deleteClusterRoleBinding({ name })
        return
      case 'horizontalpodautoscalers':
        await this.requireAutoscaling().deleteNamespacedHorizontalPodAutoscaler({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'poddisruptionbudgets':
        await this.requirePolicy().deleteNamespacedPodDisruptionBudget({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'customresourcedefinitions':
        await this.requireApiextensions().deleteCustomResourceDefinition({ name })
        return
      case 'certificatesigningrequests':
        await this.requireCertificates().deleteCertificateSigningRequest({ name })
        return
      case 'namespaces':
        await this.requireCore().deleteNamespace({ name })
        return
      case 'persistentvolumeclaims':
        await this.requireCore().deleteNamespacedPersistentVolumeClaim({
          name,
          namespace: namespace ?? 'default',
        })
        return
      case 'nodes':
        await this.requireCore().deleteNode({ name })
        return
      default:
        if (isCrKey(resourceType)) {
          await this.deleteCustom(resourceType, namespace, name)
          return
        }
        throw new Error(`Delete not supported for: ${resourceType}`)
    }
  }

  /**
   * Starts a server-side watch for a resource type and reports the full
   * item list on every change (coalesced). See startManagedWatch for the
   * reconnect and stop semantics.
   */
  startWatch(query: ResourceQuery, onChange: WatchCallback): void {
    const key = this.watchKey(query)
    this.stopWatch(key)
    // Registered synchronously, so stopWatch/stopAllWatches also catch
    // watches that are still connecting.
    this.watches.set(
      key,
      startManagedWatch({
        watch: createWatchFn(this.kc),
        path: this.watchPath(query),
        list: () => this.listResourcesWithVersion(query),
        onSnapshot: (items) =>
          onChange({ resourceType: query.resourceType, namespace: query.namespace, items }),
        label: key,
      }),
    )
  }

  private watchKey(query: ResourceQuery): string {
    return `${query.resourceType}:${query.namespace ?? '*'}`
  }

  private watchPath(query: ResourceQuery): string {
    const ns = query.namespace
    const core = (p: string) => (ns ? `/api/v1/namespaces/${ns}/${p}` : `/api/v1/${p}`)
    switch (query.resourceType) {
      case 'pods':
        return core('pods')
      case 'deployments':
        return ns ? `/apis/apps/v1/namespaces/${ns}/deployments` : '/apis/apps/v1/deployments'
      case 'replicasets':
        return ns ? `/apis/apps/v1/namespaces/${ns}/replicasets` : '/apis/apps/v1/replicasets'
      case 'daemonsets':
        return ns ? `/apis/apps/v1/namespaces/${ns}/daemonsets` : '/apis/apps/v1/daemonsets'
      case 'statefulsets':
        return ns ? `/apis/apps/v1/namespaces/${ns}/statefulsets` : '/apis/apps/v1/statefulsets'
      case 'jobs':
        return ns ? `/apis/batch/v1/namespaces/${ns}/jobs` : '/apis/batch/v1/jobs'
      case 'cronjobs':
        return ns ? `/apis/batch/v1/namespaces/${ns}/cronjobs` : '/apis/batch/v1/cronjobs'
      case 'replicationcontrollers':
        return core('replicationcontrollers')
      case 'ingresses':
        return ns
          ? `/apis/networking.k8s.io/v1/namespaces/${ns}/ingresses`
          : '/apis/networking.k8s.io/v1/ingresses'
      case 'networkpolicies':
        return ns
          ? `/apis/networking.k8s.io/v1/namespaces/${ns}/networkpolicies`
          : '/apis/networking.k8s.io/v1/networkpolicies'
      case 'endpoints':
        return core('endpoints')
      case 'serviceaccounts':
        return core('serviceaccounts')
      case 'persistentvolumes':
        return '/api/v1/persistentvolumes'
      case 'storageclasses':
        return '/apis/storage.k8s.io/v1/storageclasses'
      case 'resourcequotas':
        return core('resourcequotas')
      case 'limitranges':
        return core('limitranges')
      case 'roles':
        return ns
          ? `/apis/rbac.authorization.k8s.io/v1/namespaces/${ns}/roles`
          : '/apis/rbac.authorization.k8s.io/v1/roles'
      case 'rolebindings':
        return ns
          ? `/apis/rbac.authorization.k8s.io/v1/namespaces/${ns}/rolebindings`
          : '/apis/rbac.authorization.k8s.io/v1/rolebindings'
      case 'clusterroles':
        return '/apis/rbac.authorization.k8s.io/v1/clusterroles'
      case 'clusterrolebindings':
        return '/apis/rbac.authorization.k8s.io/v1/clusterrolebindings'
      case 'horizontalpodautoscalers':
        return ns
          ? `/apis/autoscaling/v2/namespaces/${ns}/horizontalpodautoscalers`
          : '/apis/autoscaling/v2/horizontalpodautoscalers'
      case 'poddisruptionbudgets':
        return ns
          ? `/apis/policy/v1/namespaces/${ns}/poddisruptionbudgets`
          : '/apis/policy/v1/poddisruptionbudgets'
      case 'customresourcedefinitions':
        return '/apis/apiextensions.k8s.io/v1/customresourcedefinitions'
      case 'certificatesigningrequests':
        return '/apis/certificates.k8s.io/v1/certificatesigningrequests'
      case 'services':
        return core('services')
      case 'configmaps':
        return core('configmaps')
      case 'secrets':
        return core('secrets')
      case 'persistentvolumeclaims':
        return core('persistentvolumeclaims')
      case 'nodes':
        return '/api/v1/nodes'
      case 'namespaces':
        return '/api/v1/namespaces'
      default: {
        if (!isCrKey(query.resourceType)) {
          throw new Error(`Watch not supported for: ${query.resourceType}`)
        }
        const { group, version, plural } = parseCrKey(query.resourceType)
        const base = `/apis/${group}/${version}/${plural}`
        // The UI only sets a namespace for namespaced (CR) types.
        return ns ? `/apis/${group}/${version}/namespaces/${ns}/${plural}` : base
      }
    }
  }

  stopWatch(key: string): void {
    this.watches.get(key)?.stop()
    this.watches.delete(key)
  }

  stopAllWatches(): void {
    for (const key of [...this.watches.keys()]) this.stopWatch(key)
  }

  /**
   * Streams pod logs (follow=true) over a raw HTTPS request authenticated
   * via the kubeconfig. Chunks are reported via onChunk, onEnd when the
   * stream closes. The stream is tracked under streamId and can be stopped
   * with stopLogs.
   */
  async startLogs(
    args: {
      streamId: string
      pod: string
      namespace: string
      container?: string
      previous?: boolean
    },
    onChunk: (data: string) => void,
    onEnd: () => void,
  ): Promise<void> {
    this.stopLogs(args.streamId)
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')

    const url = new URL(`/api/v1/namespaces/${args.namespace}/pods/${args.pod}/log`, cluster.server)
    url.searchParams.set('follow', 'true')
    if (args.container) url.searchParams.set('container', args.container)
    if (args.previous) url.searchParams.set('previous', 'true')

    const options: https.RequestOptions = { method: 'GET' }
    await this.kc.applyToHTTPSOptions(options)

    await new Promise<void>((resolve, reject) => {
      const req = https.request(url, options, (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          let body = ''
          res.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
          res.on('end', () => {
            this.logStreams.delete(args.streamId)
            onEnd()
            reject(new Error(`Log stream failed (${res.statusCode}): ${body}`))
          })
          return
        }
        res.on('data', (chunk: Buffer) => onChunk(chunk.toString('utf8')))
        res.on('end', () => {
          this.logStreams.delete(args.streamId)
          onEnd()
          resolve()
        })
        res.on('error', () => {
          this.logStreams.delete(args.streamId)
          onEnd()
          resolve()
        })
      })
      req.on('error', (err) => {
        // A stream we stopped ourselves (stopLogs/disconnect) was already
        // removed from the map; the resulting socket error is expected.
        const intentional = !this.logStreams.has(args.streamId)
        this.logStreams.delete(args.streamId)
        onEnd()
        if (intentional) resolve()
        else reject(err)
      })
      this.logStreams.set(args.streamId, () => req.destroy())
      req.end()
    })
  }

  stopLogs(streamId: string): void {
    const stop = this.logStreams.get(streamId)
    if (stop) {
      this.logStreams.delete(streamId)
      stop()
    }
  }

  /**
   * Opens a Kubernetes WebSocket exec session into a container.
   * Channel 0 = stdin, 1 = stdout, 2 = stderr, 3 = status, 4 = resize.
   */
  async startExec(
    args: {
      streamId: string
      pod: string
      namespace: string
      container: string
      command: string[]
      tty: boolean
    },
    onData: (data: Uint8Array, channel: number) => void,
    onEnd: (exitCode?: number, error?: string) => void,
  ): Promise<void> {
    this.stopExec(args.streamId)
    if (!this.kc.getCurrentCluster()) throw new Error('Not connected to a cluster')

    const session: ExecSession = { stdin: new PassThrough() }
    this.execSessions.set(args.streamId, session)
    const isCurrent = () => this.execSessions.get(args.streamId) === session
    const finish = (exitCode?: number, error?: string) => {
      if (!isCurrent()) return
      this.execSessions.delete(args.streamId)
      session.stdin.destroy()
      onEnd(exitCode, error)
    }

    try {
      try {
        const pod = await this.requireCore().readNamespacedPod({
          name: args.pod,
          namespace: args.namespace,
        })
        if (!isCurrent()) return
        const cs = (pod.status?.containerStatuses ?? []).find((c) => c.name === args.container)
        if (!cs) {
          finish(
            undefined,
            `Container "${args.container}" not found in pod ${args.namespace}/${args.pod}. ` +
              `Available: ${(pod.spec?.containers ?? []).map((c) => c.name).join(', ')}`,
          )
          return
        }
        if (!cs.state?.running) {
          const state = cs.state?.waiting?.reason ?? cs.state?.terminated?.reason ?? 'unknown'
          finish(
            undefined,
            `Container "${args.container}" is not running (state: ${state}). ` +
              'Start the pod before opening a shell.',
          )
          return
        }
      } catch (err) {
        if (!isCurrent()) return
        console.error('[exec] pre-flight pod read failed, continuing:', err)
      }

      const output = (channel: number) =>
        new Writable({
          write(chunk: Buffer, _encoding, callback) {
            if (isCurrent()) onData(chunk, channel)
            callback()
          },
        })
      const ws = await new Exec(this.kc).exec(
        args.namespace,
        args.pod,
        args.container,
        args.command,
        output(1),
        args.tty ? null : output(2),
        session.stdin,
        args.tty,
        (status) => {
          if (status.status === 'Success') finish(0)
          else {
            const exitCause = status.details?.causes?.find((cause) => cause.reason === 'ExitCode')
            const exitCode = exitCause?.message ? Number(exitCause.message) : undefined
            finish(
              Number.isFinite(exitCode) ? exitCode : undefined,
              status.message ?? 'Exec failed',
            )
          }
        },
      )
      if (!isCurrent()) {
        ws.close()
        return
      }
      session.ws = ws
      ws.onclose = (event: { code: number; reason: string }) => {
        if (event.code === 1000) finish()
        else finish(undefined, `WebSocket closed unexpectedly (${event.reason || event.code})`)
      }
      ws.onerror = (event: { message: string }) =>
        finish(undefined, event.message || 'WebSocket connection failed')
    } catch (err) {
      if (!isCurrent()) return
      this.execSessions.delete(args.streamId)
      session.stdin.destroy()
      if (err instanceof Error) throw err
      if (typeof err === 'object' && err !== null && 'message' in err) {
        throw new Error(String(err.message))
      }
      throw new Error(String(err))
    }
  }

  stopExec(streamId: string): void {
    const session = this.execSessions.get(streamId)
    if (session) {
      this.execSessions.delete(streamId)
      session.stdin.destroy()
      session.ws?.close()
    }
  }

  /** Sends raw bytes to the exec stdin channel (channel 0). */
  writeExec(streamId: string, data: Buffer): void {
    const session = this.execSessions.get(streamId)
    if (!session?.ws || session.ws.readyState !== session.ws.OPEN) return
    session.stdin.write(data)
  }

  /** Sends a terminal resize event on channel 4. */
  resizeExec(streamId: string, cols: number, rows: number): void {
    const session = this.execSessions.get(streamId)
    if (!session?.ws || session.ws.readyState !== session.ws.OPEN) return
    const json = JSON.stringify({ Width: cols, Height: rows })
    const payload = Buffer.from(json, 'utf8')
    const frame = new Uint8Array(1 + payload.length)
    frame[0] = 4 // resize channel
    frame.set(payload, 1)
    session.ws.send(frame)
  }

  /**
   * Port-forwards a local TCP port to a container port via the
   * pods/portforward WebSocket subresource (v1.portforward.k8s.io).
   * Data channel 0 carries raw TCP traffic; channel 1 carries errors.
   */
  startPortForward(
    args: {
      streamId: string
      pod: string
      namespace: string
      container?: string
      containerPort: number
      localPort: number
    },
    onStatus: (status: 'listening' | 'error', localPort?: number, error?: string) => void,
  ): void {
    this.stopPortForward(args.streamId)
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')
    // Pinned: the forward keeps talking to this cluster after a switch.
    const context = this.kc.getCurrentContext()
    const kc = this.pinnedKubeConfig()

    // Bind a local TCP server first so we know the port is available.
    const server = net.createServer()
    const connections = new Set<net.Socket>()

    server.on('connection', (socket) => {
      void (async () => {
        connections.add(socket)
        const input = new PassThrough()
        const output = new Writable({
          write(chunk: Buffer, _encoding, callback) {
            if (socket.destroyed) callback()
            else socket.write(chunk, callback)
          },
        })
        const errorOutput = new Writable({
          write: (chunk: Buffer, _encoding, callback) => {
            const message = chunk.toString('utf8')
            if (message) {
              socket.destroy()
              if (this.portForwards.get(args.streamId)?.server === server) {
                onStatus('error', undefined, message)
              }
            }
            callback()
          },
        })
        const cleanup = () => {
          connections.delete(socket)
          input.destroy()
        }
        socket.on('close', cleanup)
        socket.on('error', () => {
          connections.delete(socket)
          input.destroy()
        })
        socket.pipe(input)

        try {
          const ws = await new PortForward(kc).portForward(
            args.namespace,
            args.pod,
            [args.containerPort],
            output,
            errorOutput,
            input,
          )
          if (typeof ws === 'function') {
            throw new Error('Unexpected retryable port-forward connection')
          }
          if (socket.destroyed || this.portForwards.get(args.streamId)?.server !== server) {
            ws.close()
            return
          }
          ws.onclose = cleanup
          ws.onerror = () => {
            cleanup()
            socket.destroy()
            if (this.portForwards.get(args.streamId)?.server === server) {
              onStatus('error', undefined, 'Kubernetes port-forward WebSocket failed')
            }
          }
        } catch (error) {
          cleanup()
          socket.destroy()
          if (this.portForwards.get(args.streamId)?.server === server) {
            const message = error instanceof Error ? error.message : String(error)
            onStatus('error', undefined, message)
          }
        }
      })()
    })

    server.on('error', (error) => {
      for (const socket of connections) socket.destroy()
      onStatus('error', undefined, error.message)
      if (this.portForwards.get(args.streamId)?.server === server) {
        this.portForwards.delete(args.streamId)
        this.notifyPortForwards()
      }
    })

    server.listen(args.localPort, '127.0.0.1', () => {
      const addr = server.address()
      const boundPort = typeof addr === 'object' && addr ? addr.port : args.localPort
      const session: PortForwardSession = {
        server,
        connections,
        info: {
          streamId: args.streamId,
          context,
          namespace: args.namespace,
          pod: args.pod,
          container: args.container,
          containerPort: args.containerPort,
          localPort: boundPort,
        },
      }
      this.portForwards.set(args.streamId, session)
      onStatus('listening', boundPort)
      this.notifyPortForwards()
    })
  }

  stopPortForward(streamId: string): void {
    const session = this.portForwards.get(streamId)
    if (session) {
      this.portForwards.delete(streamId)
      for (const socket of session.connections) socket.destroy()
      session.server.close()
      session.server.unref()
      this.notifyPortForwards()
    }
  }

  /**
   * Partial update of one resource (scale, restart, pause, cordon, ...).
   * The path comes from the same table as the watches, so every listed type
   * (custom resources included) can be patched.
   */
  async patchResource({ ref, patchType, patch }: ResourcePatch): Promise<void> {
    const collection = this.watchPath({ resourceType: ref.resourceType, namespace: ref.namespace })
    const contentType =
      patchType === 'json' ? 'application/json-patch+json' : 'application/merge-patch+json'
    await this.sendJson(
      'PATCH',
      `${collection}/${encodeURIComponent(ref.name)}`,
      contentType,
      patch,
    )
  }

  /**
   * Evicts a pod through the Eviction API: unlike a delete, the API refuses
   * (429) when a PodDisruptionBudget would be violated.
   */
  async evictPod(namespace: string, name: string): Promise<void> {
    const path = `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(name)}/eviction`
    await this.sendJson('POST', path, 'application/json', {
      apiVersion: 'policy/v1',
      kind: 'Eviction',
      metadata: { name, namespace },
    })
  }

  /**
   * Sends a JSON body to the API server. Failures carry the status code and
   * response body like client-node's ApiException, so IPC turns them into a
   * readable "403 Forbidden: ..." message.
   */
  private async sendJson(
    method: string,
    path: string,
    contentType: string,
    body: unknown,
  ): Promise<void> {
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')
    const url = new URL(path, cluster.server)
    const options: https.RequestOptions = { method, headers: { 'Content-Type': contentType } }
    await this.kc.applyToHTTPSOptions(options)
    await new Promise<void>((resolve, reject) => {
      const req = https.request(url, options, (res) => {
        let text = ''
        res.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')))
        res.on('end', () => {
          const code = res.statusCode ?? 0
          if (code >= 400) {
            reject(
              Object.assign(new Error(`${method} ${path} failed (${code})`), { code, body: text }),
            )
          } else {
            resolve()
          }
        })
      })
      req.on('error', reject)
      req.write(JSON.stringify(body))
      req.end()
    })
  }

  /**
   * Server-side apply (application/apply-patch+yaml) of a YAML document.
   * Creates or patches the resource named in the document. The REST path is
   * built from apiVersion/kind via a static map covering the resource types
   * the UI supports.
   */
  async applyYaml(yaml: string): Promise<void> {
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')

    const doc = parseYaml(yaml) as {
      apiVersion?: string
      kind?: string
      metadata?: Record<string, unknown> & { name?: string; namespace?: string }
    }
    // Server-side apply rejects managedFields/resourceVersion from a prior GET.
    if (doc?.metadata) {
      delete doc.metadata.managedFields
      delete doc.metadata.resourceVersion
      yaml = stringifyYaml(doc)
    }
    const apiVersion = doc?.apiVersion ?? ''
    const kind = (doc?.kind ?? '').toLowerCase()
    const name = doc?.metadata?.name
    const namespace = doc?.metadata?.namespace
    if (!apiVersion || !kind || !name) {
      throw new Error('YAML must contain apiVersion, kind and metadata.name')
    }

    const url = new URL(await this.resourcePath(apiVersion, kind, name, namespace), cluster.server)
    url.searchParams.set('fieldManager', 'k8sorganizer')
    url.searchParams.set('force', 'true')

    const options: https.RequestOptions = {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/apply-patch+yaml' },
    }
    await this.kc.applyToHTTPSOptions(options)

    await new Promise<void>((resolve, reject) => {
      const req = https.request(url, options, (res) => {
        let body = ''
        res.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`Apply failed (${res.statusCode}): ${body}`))
          } else {
            resolve()
          }
        })
      })
      req.on('error', reject)
      req.write(yaml)
      req.end()
    })
  }

  /**
   * Creates a resource from a YAML document. Unlike applyYaml, this never
   * modifies an existing resource: if the name already exists in the
   * namespace, an error is thrown so the user edits it via the normal flow.
   */
  async createYaml(yaml: string): Promise<void> {
    const doc = parseYaml(yaml) as {
      apiVersion?: string
      kind?: string
      metadata?: Record<string, unknown> & { name?: string; namespace?: string }
    }
    const apiVersion = doc?.apiVersion ?? ''
    const kind = (doc?.kind ?? '').toLowerCase()
    const name = doc?.metadata?.name
    const namespace = doc?.metadata?.namespace
    if (!apiVersion || !kind || !name) {
      throw new Error('YAML must contain apiVersion, kind and metadata.name')
    }
    const path = await this.resourcePath(apiVersion, kind, name, namespace)
    if (await this.resourceExists(path)) {
      throw new Error(
        `${doc.kind} "${namespace ?? 'default'}/${name}" already exists. Open it from the list to edit it.`,
      )
    }
    await this.applyYaml(yaml)
  }

  /**
   * REST path of a single resource, derived from apiVersion/kind. Built-in
   * kinds come from a static map; anything else (custom resources) is looked
   * up through API discovery.
   */
  private async resourcePath(
    apiVersion: string,
    kind: string,
    name: string,
    namespace?: string,
  ): Promise<string> {
    const { group, version } = splitApiVersion(apiVersion)
    const base = group ? `/apis/${group}/${version}` : `/api/${version}`
    const { plural, namespaced } = await this.kindInfo(group, version, kind)
    return namespaced
      ? `${base}/namespaces/${namespace ?? 'default'}/${plural}/${name}`
      : `${base}/${plural}/${name}`
  }

  /** Plural name and scope of a kind (lowercase) in a group/version. */
  private async kindInfo(
    group: string,
    version: string,
    kind: string,
  ): Promise<{ plural: string; namespaced: boolean }> {
    const known = KIND_TO_PLURAL[kind]
    if (known) return { plural: known, namespaced: !CLUSTER_SCOPED_KINDS.includes(kind) }
    const info = findApiResource(await this.discoverResources(group, version), { kind })
    if (!info) {
      const apiVersion = group ? `${group}/${version}` : version
      throw new Error(`The cluster does not serve kind "${kind}" in ${apiVersion}`)
    }
    return { plural: info.name, namespaced: info.namespaced }
  }

  /** GETs a resource path: true on 200, false on 404. */
  private async resourceExists(path: string): Promise<boolean> {
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')
    const url = new URL(path, cluster.server)
    const options: https.RequestOptions = { method: 'GET' }
    await this.kc.applyToHTTPSOptions(options)
    return await new Promise<boolean>((resolve, reject) => {
      const req = https.request(url, options, (res) => {
        res.resume()
        if (res.statusCode === 200) resolve(true)
        else if (res.statusCode === 404) resolve(false)
        else reject(new Error(`Existence check failed (${res.statusCode})`))
      })
      req.on('error', reject)
      req.end()
    })
  }
}

/** Built-in resource types that live inside a namespace. */
const NAMESPACED_RESOURCE_TYPES: ResourceType[] = [
  'pods',
  'services',
  'configmaps',
  'secrets',
  'persistentvolumeclaims',
  'deployments',
  'replicasets',
  'daemonsets',
  'statefulsets',
  'jobs',
  'cronjobs',
  'replicationcontrollers',
  'ingresses',
  'networkpolicies',
  'endpoints',
  'serviceaccounts',
  'resourcequotas',
  'limitranges',
  'roles',
  'rolebindings',
  'horizontalpodautoscalers',
  'poddisruptionbudgets',
]

/** Built-in kinds (lowercase) that are not namespaced. */
const CLUSTER_SCOPED_KINDS = [
  'node',
  'namespace',
  'persistentvolume',
  'storageclass',
  'clusterrole',
  'clusterrolebinding',
  'customresourcedefinition',
  'certificatesigningrequest',
]

const KIND_TO_PLURAL: Record<string, string> = {
  pod: 'pods',
  deployment: 'deployments',
  replicaset: 'replicasets',
  daemonset: 'daemonsets',
  statefulset: 'statefulsets',
  job: 'jobs',
  cronjob: 'cronjobs',
  replicationcontroller: 'replicationcontrollers',
  ingress: 'ingresses',
  networkpolicy: 'networkpolicies',
  endpoints: 'endpoints',
  serviceaccount: 'serviceaccounts',
  persistentvolume: 'persistentvolumes',
  storageclass: 'storageclasses',
  resourcequota: 'resourcequotas',
  limitrange: 'limitranges',
  role: 'roles',
  rolebinding: 'rolebindings',
  clusterrole: 'clusterroles',
  clusterrolebinding: 'clusterrolebindings',
  horizontalpodautoscaler: 'horizontalpodautoscalers',
  poddisruptionbudget: 'poddisruptionbudgets',
  customresourcedefinition: 'customresourcedefinitions',
  certificatesigningrequest: 'certificatesigningrequests',
  service: 'services',
  configmap: 'configmaps',
  secret: 'secrets',
  persistentvolumeclaim: 'persistentvolumeclaims',
  node: 'nodes',
  namespace: 'namespaces',
}

const RESOURCE_TYPE_TO_KIND: Record<ResourceType, string> = {
  pods: 'Pod',
  deployments: 'Deployment',
  replicasets: 'ReplicaSet',
  daemonsets: 'DaemonSet',
  statefulsets: 'StatefulSet',
  jobs: 'Job',
  cronjobs: 'CronJob',
  replicationcontrollers: 'ReplicationController',
  ingresses: 'Ingress',
  networkpolicies: 'NetworkPolicy',
  endpoints: 'Endpoints',
  serviceaccounts: 'ServiceAccount',
  persistentvolumes: 'PersistentVolume',
  storageclasses: 'StorageClass',
  resourcequotas: 'ResourceQuota',
  limitranges: 'LimitRange',
  roles: 'Role',
  rolebindings: 'RoleBinding',
  clusterroles: 'ClusterRole',
  clusterrolebindings: 'ClusterRoleBinding',
  horizontalpodautoscalers: 'HorizontalPodAutoscaler',
  poddisruptionbudgets: 'PodDisruptionBudget',
  customresourcedefinitions: 'CustomResourceDefinition',
  certificatesigningrequests: 'CertificateSigningRequest',
  services: 'Service',
  configmaps: 'ConfigMap',
  secrets: 'Secret',
  persistentvolumeclaims: 'PersistentVolumeClaim',
  nodes: 'Node',
  namespaces: 'Namespace',
}

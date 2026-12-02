import crypto from 'node:crypto'
import https from 'node:https'
import net from 'node:net'
import {
  ApiextensionsV1Api,
  AppsV1Api,
  AutoscalingV2Api,
  BatchV1Api,
  CertificatesV1Api,
  CoreV1Api,
  CustomObjectsApi,
  KubeConfig,
  NetworkingV1Api,
  PolicyV1Api,
  RbacAuthorizationV1Api,
  StorageV1Api,
  VersionApi,
  Watch,
} from '@kubernetes/client-node'
import { isCrKey, parseCrKey } from '@shared/cr'
import type {
  ConnectionInfo,
  KubeContextInfo,
  ResourceQuery,
  ResourcesChangedPayload,
  ResourceType,
} from '@shared/ipc'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { HelmManager } from './helm'

interface ExecSession {
  ws: WebSocket
  onData: (data: Uint8Array, channel: number) => void
  onEnd: (exitCode?: number, error?: string) => void
}

interface PortForwardSession {
  ws: WebSocket
  server: net.Server
  localPort: number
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
  private crdScopes = new Map<string, string>()
  private connection: ConnectionInfo | null = null
  private watches = new Map<string, AbortController>()
  private logStreams = new Map<string, () => void>()
  private execSessions = new Map<string, ExecSession>()
  private portForwards = new Map<string, PortForwardSession>()
  private helm?: HelmManager
  private onConnectionChanged: ConnectionCallback | null = null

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

  async connect(contextName: string): Promise<ConnectionInfo> {
    const ctx = this.kc.getContextObject(contextName)
    if (!ctx) {
      throw new Error(`Context not found in kubeconfig: ${contextName}`)
    }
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
    this.crdScopes.clear()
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
    this.crdScopes.clear()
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

  /** Scope ("Namespaced" | "Cluster") of a CRD, looked up once and cached. */
  private async crdScopeOf(plural: string, group: string): Promise<string> {
    const key = `${plural}.${group}`
    const cached = this.crdScopes.get(key)
    if (cached) return cached
    const crd = await this.requireApiextensions().readCustomResourceDefinition({ name: key })
    const scope = (crd as { spec?: { scope?: string } }).spec?.scope ?? 'Namespaced'
    this.crdScopes.set(key, scope)
    return scope
  }

  /** Lists a custom resource type given as cr:<group>/<version>/<plural>. */
  private async listCustom(resourceType: string, namespace?: string): Promise<unknown[]> {
    const { group, version, plural } = parseCrKey(resourceType)
    const custom = this.requireCustom()
    const scope = await this.crdScopeOf(plural, group)
    if (scope === 'Cluster') {
      return (await custom.listClusterCustomObject({ group, version, plural })).items
    }
    return namespace
      ? (await custom.listNamespacedCustomObject({ group, version, plural, namespace })).items
      : (await custom.listCustomObjectForAllNamespaces({ group, version, resourcePlural: plural }))
          .items
  }

  private async readCustom(
    resourceType: string,
    namespace: string | undefined,
    name: string,
  ): Promise<unknown> {
    const { group, version, plural } = parseCrKey(resourceType)
    const custom = this.requireCustom()
    const scope = await this.crdScopeOf(plural, group)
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
    const scope = await this.crdScopeOf(plural, group)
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

  /** Kind of a custom resource type, from its CRD (for the events field selector). */
  private async customKindOf(resourceType: string): Promise<string> {
    const { group, plural } = parseCrKey(resourceType)
    const crd = await this.requireApiextensions().readCustomResourceDefinition({
      name: `${plural}.${group}`,
    })
    return (crd as { spec?: { names?: { kind?: string } } }).spec?.names?.kind ?? plural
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

  async listResources(query: ResourceQuery): Promise<unknown[]> {
    const { resourceType, namespace } = query
    switch (resourceType) {
      case 'pods':
        return (await this.requireCore().listPodForAllNamespaces()).items
      case 'namespaces':
        return (await this.requireCore().listNamespace()).items
      case 'nodes':
        return (await this.requireCore().listNode()).items
      case 'services':
        return namespace
          ? (await this.requireCore().listNamespacedService({ namespace })).items
          : (await this.requireCore().listServiceForAllNamespaces()).items
      case 'configmaps':
        return namespace
          ? (await this.requireCore().listNamespacedConfigMap({ namespace })).items
          : (await this.requireCore().listConfigMapForAllNamespaces()).items
      case 'secrets':
        return namespace
          ? (await this.requireCore().listNamespacedSecret({ namespace })).items
          : (await this.requireCore().listSecretForAllNamespaces()).items
      case 'persistentvolumeclaims':
        return namespace
          ? (await this.requireCore().listNamespacedPersistentVolumeClaim({ namespace })).items
          : (await this.requireCore().listPersistentVolumeClaimForAllNamespaces()).items
      case 'deployments':
        return namespace
          ? (await this.requireApps().listNamespacedDeployment({ namespace })).items
          : (await this.requireApps().listDeploymentForAllNamespaces()).items
      case 'replicasets':
        return namespace
          ? (await this.requireApps().listNamespacedReplicaSet({ namespace })).items
          : (await this.requireApps().listReplicaSetForAllNamespaces()).items
      case 'daemonsets':
        return namespace
          ? (await this.requireApps().listNamespacedDaemonSet({ namespace })).items
          : (await this.requireApps().listDaemonSetForAllNamespaces()).items
      case 'statefulsets':
        return namespace
          ? (await this.requireApps().listNamespacedStatefulSet({ namespace })).items
          : (await this.requireApps().listStatefulSetForAllNamespaces()).items
      case 'jobs':
        return namespace
          ? (await this.requireBatch().listNamespacedJob({ namespace })).items
          : (await this.requireBatch().listJobForAllNamespaces()).items
      case 'cronjobs':
        return namespace
          ? (await this.requireBatch().listNamespacedCronJob({ namespace })).items
          : (await this.requireBatch().listCronJobForAllNamespaces()).items
      case 'replicationcontrollers':
        return namespace
          ? (await this.requireCore().listNamespacedReplicationController({ namespace })).items
          : (await this.requireCore().listReplicationControllerForAllNamespaces()).items
      case 'ingresses':
        return namespace
          ? (await this.requireNetworking().listNamespacedIngress({ namespace })).items
          : (await this.requireNetworking().listIngressForAllNamespaces()).items
      case 'networkpolicies':
        return namespace
          ? (await this.requireNetworking().listNamespacedNetworkPolicy({ namespace })).items
          : (await this.requireNetworking().listNetworkPolicyForAllNamespaces()).items
      case 'endpoints':
        return namespace
          ? (await this.requireCore().listNamespacedEndpoints({ namespace })).items
          : (await this.requireCore().listEndpointsForAllNamespaces()).items
      case 'serviceaccounts':
        return namespace
          ? (await this.requireCore().listNamespacedServiceAccount({ namespace })).items
          : (await this.requireCore().listServiceAccountForAllNamespaces()).items
      case 'persistentvolumes':
        return (await this.requireCore().listPersistentVolume()).items
      case 'storageclasses':
        return (await this.requireStorage().listStorageClass()).items
      case 'resourcequotas':
        return namespace
          ? (await this.requireCore().listNamespacedResourceQuota({ namespace })).items
          : (await this.requireCore().listResourceQuotaForAllNamespaces()).items
      case 'limitranges':
        return namespace
          ? (await this.requireCore().listNamespacedLimitRange({ namespace })).items
          : (await this.requireCore().listLimitRangeForAllNamespaces()).items
      case 'roles':
        return namespace
          ? (await this.requireRbac().listNamespacedRole({ namespace })).items
          : (await this.requireRbac().listRoleForAllNamespaces()).items
      case 'rolebindings':
        return namespace
          ? (await this.requireRbac().listNamespacedRoleBinding({ namespace })).items
          : (await this.requireRbac().listRoleBindingForAllNamespaces()).items
      case 'clusterroles':
        return (await this.requireRbac().listClusterRole()).items
      case 'clusterrolebindings':
        return (await this.requireRbac().listClusterRoleBinding()).items
      case 'horizontalpodautoscalers':
        return namespace
          ? (await this.requireAutoscaling().listNamespacedHorizontalPodAutoscaler({ namespace }))
              .items
          : (await this.requireAutoscaling().listHorizontalPodAutoscalerForAllNamespaces()).items
      case 'poddisruptionbudgets':
        return namespace
          ? (await this.requirePolicy().listNamespacedPodDisruptionBudget({ namespace })).items
          : (await this.requirePolicy().listPodDisruptionBudgetForAllNamespaces()).items
      case 'customresourcedefinitions':
        return (await this.requireApiextensions().listCustomResourceDefinition()).items
      case 'certificatesigningrequests':
        return (await this.requireCertificates().listCertificateSigningRequest()).items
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
   * item list on every change. Reconnects automatically on stream errors.
   */
  startWatch(query: ResourceQuery, onChange: WatchCallback): void {
    const key = this.watchKey(query)
    this.stopWatch(key)

    const watch = new Watch(this.kc)
    let controller: AbortController | undefined
    const emit = async () => {
      try {
        const items = await this.listResources(query)
        onChange({ resourceType: query.resourceType, namespace: query.namespace, items })
      } catch (err) {
        console.error(`Watch refresh failed for ${key}:`, err)
      }
    }

    void watch
      .watch(
        this.watchPath(query),
        { watch: true },
        // On any change event, re-list so the renderer always gets a full snapshot.
        () => void emit(),
        (err) => {
          // An abort we triggered ourselves via stopWatch is not an error.
          if (controller?.signal.aborted || !this.watches.has(key)) return
          console.error(`Watch stream error for ${key}, reconnecting:`, err)
          setTimeout(() => {
            if (this.watches.get(key) === controller && !controller?.signal.aborted) {
              this.startWatch(query, onChange)
            }
          }, 2000)
        },
      )
      .then((c) => {
        controller = c
        this.watches.set(key, c)
      })
      .catch((err) => console.error(`Watch setup failed for ${key}:`, err))

    void emit()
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
    const controller = this.watches.get(key)
    if (controller) {
      controller.abort()
      this.watches.delete(key)
    }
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
   * Opens a WebSocket exec session into a container using the
   * v4.channel.k8s.io subprotocol. Channel 0 = stdin, 1 = stdout,
   * 2 = stderr, 3 = error (metav1.Status JSON), 4 = resize.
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
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')

    // Pre-flight: verify the pod exists and the container is running.
    // Exec against a non-running container fails with an opaque WS close.
    try {
      const pod = await this.requireCore().readNamespacedPod({
        name: args.pod,
        namespace: args.namespace,
      })
      const cs = (pod.status?.containerStatuses ?? []).find((c) => c.name === args.container)
      if (!cs) {
        throw new Error(
          `Container "${args.container}" not found in pod ${args.namespace}/${args.pod}. ` +
            `Available: ${(pod.spec?.containers ?? []).map((c) => c.name).join(', ')}`,
        )
      }
      if (!cs.state?.running) {
        const state = cs.state?.waiting?.reason ?? cs.state?.terminated?.reason ?? 'unknown'
        throw new Error(
          `Container "${args.container}" is not running (state: ${state}). ` +
            `Start the pod before opening a shell.`,
        )
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('not found') || err.message.includes('not running'))
      ) {
        onEnd(undefined, err.message)
        return
      }
      // Pod read failed (RBAC?) — continue anyway, the WS error will tell us.
      console.error('[exec] pre-flight pod read failed, continuing:', err)
    }

    let ended = false
    const finish = (exitCode?: number, error?: string) => {
      if (ended) return
      ended = true
      if (this.execSessions.has(args.streamId)) {
        this.execSessions.delete(args.streamId)
        onEnd(exitCode, error)
      }
    }

    const url = new URL(
      `/api/v1/namespaces/${args.namespace}/pods/${args.pod}/exec`,
      cluster.server,
    )
    url.protocol = cluster.server.startsWith('https') ? 'wss:' : 'ws:'
    url.searchParams.set('container', args.container)
    url.searchParams.set('stdin', 'true')
    url.searchParams.set('stdout', 'true')
    url.searchParams.set('stderr', args.tty ? 'false' : 'true')
    url.searchParams.set('tty', args.tty ? 'true' : 'false')
    for (const cmd of args.command) url.searchParams.append('command', cmd)

    // applyToHTTPSOptions is async — must await so auth headers are populated.
    const headers: Record<string, string> = {}
    const opts: https.RequestOptions = { headers }
    await this.kc.applyToHTTPSOptions(opts)
    if (opts.headers) {
      const h = opts.headers as Record<string, string | string[] | number>
      for (const [k, v] of Object.entries(h)) {
        if (v === undefined) continue
        // Skip headers that would break a WebSocket upgrade handshake.
        const lk = k.toLowerCase()
        if (lk === 'host' || lk === 'connection' || lk === 'upgrade' || lk === 'content-length')
          continue
        headers[k] = Array.isArray(v) ? v.join(', ') : String(v)
      }
    }

    // TLS config: applyToHTTPSOptions puts ca/cert/key/rejectUnauthorized into
    // an https.Agent (opts.agent). Extract them and pass to the WebSocket
    // options so undici's internal TLS uses the same trust material.
    const agentOpts = (opts.agent as { options?: Record<string, unknown> } | undefined)?.options
    const wsOptions: Record<string, unknown> = { headers }
    if (agentOpts) {
      for (const key of [
        'ca',
        'cert',
        'key',
        'pfx',
        'passphrase',
        'rejectUnauthorized',
        'servername',
      ] as const) {
        if (agentOpts[key] !== undefined) wsOptions[key] = agentOpts[key]
      }
    }
    if (cluster.skipTLSVerify) wsOptions.rejectUnauthorized = false

    // HTTP pre-flight: a plain GET to the exec endpoint reveals the real
    // HTTP status (403 RBAC, 404 pod missing, 400 container not running)
    // that the WebSocket API hides behind close code 1006.
    try {
      const preflight = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const preOpts: https.RequestOptions = {
          method: 'GET',
          headers: {
            ...headers,
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Protocol': 'v4.channel.k8s.io',
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Key': Buffer.from(crypto.randomBytes(16)).toString('base64'),
          },
        }
        void this.kc.applyToHTTPSOptions(preOpts).then(() => {
          // https.request requires https: protocol, not wss:.
          const httpUrl = new URL(url.toString())
          httpUrl.protocol = cluster.server.startsWith('https') ? 'https:' : 'http:'
          const req = https.request(httpUrl, preOpts, (res) => {
            // Resolve on headers, not on body end: a 101 Switching Protocols
            // response upgrades the socket and 'end' never fires, which would
            // hang this promise forever.
            const status = res.statusCode ?? 0
            if (status === 101) {
              res.resume() // drain and destroy the upgraded socket
              resolve({ status, body: '' })
              return
            }
            let body = ''
            res.on('data', (c: Buffer) => (body += c.toString('utf8')))
            res.on('end', () => resolve({ status, body }))
          })
          req.on('error', reject)
          req.setTimeout(10000, () => {
            req.destroy(new Error('pre-flight timed out'))
          })
          req.end()
        })
      })
      if (preflight.status === 101) {
        // Server accepted the upgrade — but our pre-flight consumed it.
        // This shouldn't normally happen; fall through to open a fresh WS.
      } else if (preflight.status === 403) {
        finish(
          undefined,
          `Forbidden (403): RBAC denies pods/exec on ${args.namespace}/${args.pod}. ${preflight.body.slice(0, 200)}`,
        )
        return
      } else if (preflight.status === 404) {
        finish(
          undefined,
          `Not found (404): pod ${args.namespace}/${args.pod} or container "${args.container}" does not exist.`,
        )
        return
      } else if (preflight.status >= 400) {
        finish(
          undefined,
          `Exec pre-flight failed (HTTP ${preflight.status}): ${preflight.body.slice(0, 200)}`,
        )
        return
      }
    } catch (err) {
      console.error('[exec] pre-flight request failed, continuing with WS:', err)
    }

    // Node's global WebSocket (undici) accepts an options object as the third
    // argument; the DOM lib types don't include it, so cast.
    // Offer v4 first (widely supported), then v5 (K8s 1.30+).
    const WS = WebSocket as unknown as new (
      url: string,
      protocols: string[],
      options: Record<string, unknown>,
    ) => WebSocket
    const ws = new WS(url.toString(), ['v4.channel.k8s.io', 'v5.channel.k8s.io'], wsOptions)
    ws.binaryType = 'arraybuffer'

    const session: ExecSession = { ws, onData, onEnd }
    this.execSessions.set(args.streamId, session)

    ws.onmessage = (ev: MessageEvent) => {
      const buf = new Uint8Array(ev.data as ArrayBuffer)
      if (buf.length === 0) return
      const channel = buf[0]
      const payload = buf.slice(1)
      if (channel === 3) {
        // Error channel: metav1.Status JSON.
        try {
          const status = JSON.parse(Buffer.from(payload).toString('utf8')) as {
            status?: string
            code?: number
            message?: string
          }
          if (status.status === 'Success') {
            finish(0)
          } else {
            finish(status.code, status.message ?? 'Exec failed')
          }
        } catch {
          finish(undefined, 'Unknown exec error')
        }
        return
      }
      onData(payload, channel)
    }

    ws.onclose = (ev: CloseEvent) => {
      // Close codes: 1008 = policy violation (RBAC), 1006 = abnormal.
      const reason = ev.reason || `close code ${ev.code}`
      console.error(
        `[exec] WebSocket closed for ${args.pod}/${args.container}: code=${ev.code} reason=${reason}`,
      )
      if (ev.code === 1008) {
        finish(
          undefined,
          `Forbidden (close 1008): your RBAC role may not allow pods/exec on ${args.namespace}/${args.pod}`,
        )
      } else if (ev.code !== 1000 && !ended) {
        finish(undefined, `WebSocket closed unexpectedly (${reason})`)
      } else {
        finish()
      }
    }

    ws.onerror = (ev: Event) => {
      // In Node.js the error event is a plain Event, not ErrorEvent (browser).
      const msg =
        'message' in ev && typeof ev.message === 'string'
          ? ev.message
          : 'WebSocket connection failed'
      console.error(`[exec] WebSocket error for ${args.pod}/${args.container}:`, msg)
      finish(undefined, `${msg} — check cluster URL, TLS, and RBAC pods/exec permission`)
    }
  }

  stopExec(streamId: string): void {
    const session = this.execSessions.get(streamId)
    if (session) {
      this.execSessions.delete(streamId)
      try {
        session.ws.close()
      } catch {
        // already closed
      }
    }
  }

  /** Sends raw bytes to the exec stdin channel (channel 0). */
  writeExec(streamId: string, data: Buffer): void {
    const session = this.execSessions.get(streamId)
    if (!session || session.ws.readyState !== WebSocket.OPEN) return
    const frame = new Uint8Array(1 + data.length)
    frame[0] = 0 // stdin channel
    frame.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 1)
    session.ws.send(frame)
  }

  /** Sends a terminal resize event on channel 4. */
  resizeExec(streamId: string, cols: number, rows: number): void {
    const session = this.execSessions.get(streamId)
    if (!session || session.ws.readyState !== WebSocket.OPEN) return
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
      containerPort: number
      localPort: number
    },
    onStatus: (status: 'listening' | 'error', localPort?: number, error?: string) => void,
  ): void {
    this.stopPortForward(args.streamId)
    const cluster = this.kc.getCurrentCluster()
    if (!cluster) throw new Error('Not connected to a cluster')

    // Bind a local TCP server first so we know the port is available.
    const server = net.createServer()
    const wsConnections = new Set<WebSocket>()

    server.on('connection', async (socket) => {
      const url = new URL(
        `/api/v1/namespaces/${args.namespace}/pods/${args.pod}/portforward`,
        cluster.server,
      )
      url.protocol = cluster.server.startsWith('https') ? 'wss:' : 'ws:'
      url.searchParams.set('ports', String(args.containerPort))

      // applyToHTTPSOptions is async — await so auth headers are populated.
      const headers: Record<string, string> = {}
      const opts: https.RequestOptions = { headers }
      await this.kc.applyToHTTPSOptions(opts)
      if (opts.headers) {
        const h = opts.headers as Record<string, string | string[] | number>
        for (const [k, v] of Object.entries(h)) {
          if (v === undefined) continue
          const lk = k.toLowerCase()
          if (lk === 'host' || lk === 'connection' || lk === 'upgrade' || lk === 'content-length')
            continue
          headers[k] = Array.isArray(v) ? v.join(', ') : String(v)
        }
      }
      const agentOpts = (opts.agent as { options?: Record<string, unknown> } | undefined)?.options
      const wsOptions: Record<string, unknown> = { headers }
      if (agentOpts) {
        for (const key of [
          'ca',
          'cert',
          'key',
          'pfx',
          'passphrase',
          'rejectUnauthorized',
          'servername',
        ] as const) {
          if (agentOpts[key] !== undefined) wsOptions[key] = agentOpts[key]
        }
      }
      if (cluster.skipTLSVerify) wsOptions.rejectUnauthorized = false

      const WS = WebSocket as unknown as new (
        url: string,
        protocols: string[],
        options: Record<string, unknown>,
      ) => WebSocket
      const ws = new WS(url.toString(), ['v1.portforward.k8s.io'], wsOptions)
      ws.binaryType = 'arraybuffer'
      wsConnections.add(ws)

      // Each WS connection carries one forwarded stream. Channel 0 = data.
      // The first byte of each frame is the channel; the rest is payload.
      // Port-forward uses a 2-byte port prefix before the channel byte.
      let wsOpen = false
      ws.onopen = () => {
        wsOpen = true
        // Send the port number as the first frame (2 bytes, big-endian).
        const portBuf = new Uint8Array(2)
        portBuf[0] = (args.containerPort >> 8) & 0xff
        portBuf[1] = args.containerPort & 0xff
        ws.send(portBuf)
      }

      ws.onmessage = (ev: MessageEvent) => {
        const buf = new Uint8Array(ev.data as ArrayBuffer)
        if (buf.length < 3) return
        // First 2 bytes: port, byte 2: channel, rest: data
        const channel = buf[2]
        const payload = buf.slice(3)
        if (channel === 0) {
          socket.write(Buffer.from(payload))
        }
        // channel 1 = error, ignore for now
      }

      ws.onclose = () => {
        wsConnections.delete(ws)
        socket.destroy()
      }

      ws.onerror = () => {
        wsConnections.delete(ws)
        socket.destroy()
      }

      socket.on('data', (data: Buffer) => {
        if (wsOpen && ws.readyState === WebSocket.OPEN) {
          // Frame: [portHi, portLo, channel=0, ...data]
          const frame = new Uint8Array(3 + data.length)
          frame[0] = (args.containerPort >> 8) & 0xff
          frame[1] = args.containerPort & 0xff
          frame[2] = 0
          frame.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 3)
          ws.send(frame)
        }
      })

      socket.on('close', () => {
        if (ws.readyState === WebSocket.OPEN) ws.close()
        wsConnections.delete(ws)
      })

      socket.on('error', () => {
        if (ws.readyState === WebSocket.OPEN) ws.close()
        wsConnections.delete(ws)
      })
    })

    server.on('error', (err) => {
      onStatus('error', undefined, err.message)
      this.portForwards.delete(args.streamId)
    })

    server.listen(args.localPort, '127.0.0.1', () => {
      const addr = server.address()
      const boundPort = typeof addr === 'object' && addr ? addr.port : args.localPort
      const session: PortForwardSession = { ws: null as never, server, localPort: boundPort }
      this.portForwards.set(args.streamId, session)
      onStatus('listening', boundPort)
    })
  }

  stopPortForward(streamId: string): void {
    const session = this.portForwards.get(streamId)
    if (session) {
      this.portForwards.delete(streamId)
      session.server.close()
      session.server.unref()
    }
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

    const url = new URL(this.resourcePath(apiVersion, kind, name, namespace), cluster.server)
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
    const path = this.resourcePath(apiVersion, kind, name, namespace)
    if (await this.resourceExists(path)) {
      throw new Error(
        `${doc.kind} "${namespace ?? 'default'}/${name}" already exists. Open it from the list to edit it.`,
      )
    }
    await this.applyYaml(yaml)
  }

  /** REST path of a single resource, derived from apiVersion/kind. */
  private resourcePath(apiVersion: string, kind: string, name: string, namespace?: string): string {
    const plural = KIND_TO_PLURAL[kind]
    if (!plural) throw new Error(`Unsupported kind: ${kind}`)
    const [group, version] = apiVersion.includes('/') ? apiVersion.split('/') : ['', apiVersion]
    const base = group ? `/apis/${group}/${version}` : `/api/${version}`
    const namespaced = ![
      'node',
      'namespace',
      'persistentvolume',
      'storageclass',
      'clusterrole',
      'clusterrolebinding',
      'customresourcedefinition',
      'certificatesigningrequest',
    ].includes(kind)
    return namespaced
      ? `${base}/namespaces/${namespace ?? 'default'}/${plural}/${name}`
      : `${base}/${plural}/${name}`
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

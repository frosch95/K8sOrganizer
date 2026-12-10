/**
 * Shared IPC contract between the Electron main process and the renderer.
 * Channel names and payload types live here so both sides stay in sync.
 */

export const IpcChannel = {
  ListContexts: 'k8s:list-contexts',
  ListKubeConfigFiles: 'k8s:kubeconfig-files',
  ListKubeConfigEntries: 'k8s:kubeconfig-list',
  SaveKubeConfigEntry: 'k8s:kubeconfig-save-entry',
  DeleteKubeConfigEntry: 'k8s:kubeconfig-delete-entry',
  SetDefaultKubeContext: 'k8s:kubeconfig-set-default',
  Connect: 'k8s:connect',
  Disconnect: 'k8s:disconnect',
  GetConnection: 'k8s:get-connection',
  ListNamespaces: 'k8s:list-namespaces',
  ListNamespaceContents: 'k8s:list-namespace-contents',
  ListNamespaceStats: 'k8s:list-namespace-stats',
  ListResources: 'k8s:list-resources',
  ListCrds: 'k8s:list-crds',
  GetResource: 'k8s:get-resource',
  ListEvents: 'k8s:list-events',
  ApplyYaml: 'k8s:apply-yaml',
  CreateYaml: 'k8s:create-yaml',
  DeleteResource: 'k8s:delete-resource',
  PatchResource: 'k8s:patch-resource',
  EvictPod: 'k8s:evict-pod',
  GetLogs: 'k8s:get-logs',
  StopLogs: 'k8s:stop-logs',
  ExecStart: 'k8s:exec-start',
  ExecStop: 'k8s:exec-stop',
  ExecInput: 'k8s:exec-input',
  ExecResize: 'k8s:exec-resize',
  PortForwardStart: 'k8s:portforward-start',
  PortForwardStop: 'k8s:portforward-stop',
  PortForwardList: 'k8s:portforward-list',
  ListHelmReleases: 'k8s:list-helm-releases',
  HelmReleaseDetail: 'k8s:helm-release-detail',
  HelmInstall: 'k8s:helm-install',
  HelmUpgrade: 'k8s:helm-upgrade',
  HelmUninstall: 'k8s:helm-uninstall',
  GetAppInfo: 'k8s:get-app-info',
  GetAutoUpdateEnabled: 'k8s:get-auto-update-enabled',
  SetAutoUpdateEnabled: 'k8s:set-auto-update-enabled',
  CheckForUpdates: 'k8s:check-for-updates',
  DownloadUpdate: 'k8s:download-update',
  InstallUpdate: 'k8s:install-update',
  GetUpdateStatus: 'k8s:get-update-status',
  RunAnalysis: 'k8s:analysis-run',
  ListAnalysisRuns: 'k8s:analysis-list-runs',
  GetAnalysisRun: 'k8s:analysis-get-run',
  DeleteAnalysisRun: 'k8s:analysis-delete-run',
  // Fire-and-forget commands sent from the renderer (ipcRenderer.send).
  WatchStart: 'k8s:watch:start',
  WatchStop: 'k8s:watch:stop',
  HelmWatchStart: 'k8s:helm-watch:start',
  HelmWatchStop: 'k8s:helm-watch:stop',
} as const

/** Events pushed from main to renderer (watch streams, log streams). */
export const IpcEvent = {
  ResourcesChanged: 'k8s:resources-changed',
  ConnectionChanged: 'k8s:connection-changed',
  LogsChunk: 'k8s:logs-chunk',
  LogsEnded: 'k8s:logs-ended',
  ExecData: 'k8s:exec-data',
  ExecEnded: 'k8s:exec-ended',
  PortForwardStatus: 'k8s:portforward-status',
  PortForwardsChanged: 'k8s:portforwards-changed',
  HelmReleasesChanged: 'k8s:helm-releases-changed',
  UpdateStatus: 'k8s:update-status',
  KubeConfigChanged: 'k8s:kubeconfig-changed',
} as const

/** Static app metadata shown in the Settings dialog (About section). */
export interface AppInfo {
  version: string
  license: string
  repositoryUrl: string
  /** Short git commit hash of the build ('unknown' when not stamped). */
  commit: string
  /** ISO build timestamp ('dev' when not stamped). */
  buildDate: string
}

export type UpdateStatusState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateStatusPayload {
  state: UpdateStatusState
  currentVersion: string
  version?: string
  percent?: number
  bytesPerSecond?: number
  transferred?: number
  total?: number
  message?: string
}

export interface KubeContextInfo {
  name: string
  cluster: string
  user: string
  current: boolean
}

export type KubeConfigEntryKind = 'context' | 'cluster' | 'user'

export interface KubeConfigContextEntry {
  name: string
  cluster: string
  user: string
  namespace?: string
}

/** Raw cluster/user entry as a plain object (credentials included); always has `name`. */
export type KubeConfigNamedEntry = Record<string, unknown> & { name: string }

export interface KubeConfigFileContent {
  currentContext: string
  contexts: KubeConfigContextEntry[]
  clusters: KubeConfigNamedEntry[]
  users: KubeConfigNamedEntry[]
}

export interface SaveKubeConfigEntryArgs {
  file: string
  kind: KubeConfigEntryKind
  /** Name of the entry being replaced; omit when adding a new one. */
  name?: string
  /** Set for kind === 'context' (structured form). */
  context?: KubeConfigContextEntry
  /** Set for kind === 'cluster' | 'user': a single-entry YAML document. */
  yaml?: string
}

export interface KubeConfigChangedPayload {
  file: string
  content: KubeConfigFileContent
}

export interface ConnectionInfo {
  contextName: string
  server: string
  version?: string
}

export type ResourceType =
  | 'pods'
  | 'deployments'
  | 'replicasets'
  | 'daemonsets'
  | 'statefulsets'
  | 'jobs'
  | 'cronjobs'
  | 'replicationcontrollers'
  | 'ingresses'
  | 'networkpolicies'
  | 'endpoints'
  | 'serviceaccounts'
  | 'persistentvolumes'
  | 'storageclasses'
  | 'resourcequotas'
  | 'limitranges'
  | 'roles'
  | 'rolebindings'
  | 'clusterroles'
  | 'clusterrolebindings'
  | 'horizontalpodautoscalers'
  | 'poddisruptionbudgets'
  | 'customresourcedefinitions'
  | 'certificatesigningrequests'
  | 'services'
  | 'configmaps'
  | 'secrets'
  | 'nodes'
  | 'namespaces'
  | 'persistentvolumeclaims'

export interface ResourceQuery {
  resourceType: ResourceType
  namespace?: string
}

/** Object count of one kind inside a namespace (delete confirmation). */
export interface NamespaceContentCount {
  kind: string
  resourceType: string
  count: number
}

/** Object and pod totals of one namespace (namespaces table columns). */
export interface NamespaceStats {
  objects: number
  pods: number
}

export interface ResourceRef {
  resourceType: ResourceType
  namespace?: string
  name: string
}

/**
 * A partial update of one resource: a JSON merge patch (RFC 7386) for field
 * changes, or a JSON patch (RFC 6902) to replace whole subtrees.
 */
export interface ResourcePatch {
  ref: ResourceRef
  patchType: 'merge' | 'json'
  patch: unknown
}

export interface ResourcesChangedPayload {
  resourceType: ResourceType
  namespace?: string
  items: unknown[]
}

export interface LogsChunkPayload {
  streamId: string
  pod: string
  namespace: string
  container?: string
  data: string
}

export interface LogsEndedPayload {
  streamId: string
}

export interface ExecDataPayload {
  streamId: string
  /** Base64-encoded binary chunk from stdout/stderr (channel 1/2). */
  data: string
  /** Which channel the data came from: 1 = stdout, 2 = stderr. */
  channel: 1 | 2
}

export interface ExecEndedPayload {
  streamId: string
  /** Exit code when the process ended normally, undefined on error. */
  exitCode?: number
  error?: string
}

export interface PortForwardStatusPayload {
  streamId: string
  /** 'listening' when the local port is bound, 'error' on failure. */
  status: 'listening' | 'error'
  localPort?: number
  error?: string
}

export interface ExecArgs {
  streamId: string
  pod: string
  namespace: string
  container: string
  command: string[]
  tty: boolean
}

/** Arguments for starting a pod log stream. */
export interface LogsArgs {
  pod: string
  namespace: string
  container?: string
  streamId: string
  previous?: boolean
}

export interface PortForwardArgs {
  streamId: string
  pod: string
  namespace: string
  /** Container the port belongs to (informational; the pod is what is forwarded). */
  container?: string
  containerPort: number
  localPort: number
}

/**
 * One active port forward. Forwards are pinned to the kubeconfig context
 * they were started in and keep running when another cluster is selected.
 */
export interface PortForwardInfo {
  streamId: string
  context: string
  namespace: string
  pod: string
  container?: string
  containerPort: number
  localPort: number
}

/** Summary of one Helm release (from its owner=helm Secret labels + decoded payload). */
export interface HelmReleaseInfo {
  name: string
  namespace: string
  revision: number
  status: string
  chart: string
  appVersion?: string
  updated?: string
}

/** Full detail of the latest revision plus the release history. */
export interface HelmReleaseDetail extends HelmReleaseInfo {
  manifest: string
  values: string
  notes?: string
  history: HelmReleaseInfo[]
}

export interface HelmInstallArgs {
  name: string
  namespace: string
  /** Repo chart (e.g. bitnami/nginx) or path to a local chart directory. */
  chart: string
  valuesYaml?: string
}

/** Stable id of one analysis plugin; the renderer matches it to its display component. */

export type AnalysisPluginId =
  | 'services-without-pods'
  | 'ingresses-without-service'
  | 'unused-configmaps'
  | 'unused-secrets'
  | 'pods-error-state'
  | 'frequent-restarts'
  | 'missing-resource-limits'
  | 'latest-image-tag'
  | 'missing-health-probes'
  | 'selector-mismatch'
  | 'service-targetport-mismatch'
  | 'unused-serviceaccounts'
  | 'pvc-not-bound'
  | 'unused-pvcs'
  | 'nodes-not-ready'
  | 'single-replica'
  | 'missing-pdb'
  | 'jobs-without-ttl'
  | 'ingress-without-tls'
  | 'insecure-pod-spec'
  | 'rbac-wildcard'
  | 'tls-cert-expiring'
  | 'warning-events'
  | 'unhealthy-rollouts'
  | 'failed-jobs'
  | 'namespaces-without-networkpolicy'
  | 'risky-rbac-bindings'
  | 'loadbalancer-without-address'
  | 'hpa-problems'
  | 'resourcequota-near-limit'
  | 'cordoned-nodes'
  | 'pods-stuck-terminating'
  | 'released-pvs'
  | 'pods-without-controller'
  | 'ingress-conflicts'
  | 'node-overcommit'

/** Severity of an analysis: 1 = harmless, 5 = critical. */
export type AnalysisSeverity = 1 | 2 | 3 | 4 | 5

/** One problem found by an analysis plugin. */

export interface AnalysisFinding {
  namespace?: string
  name: string
  /** Human-readable description of the problem (locale-independent, from the plugin). */
  message: string
  /** The affected resource; the UI can open it from the finding. Absent for events on kinds the app cannot open. */
  ref?: ResourceRef
}

/** Findings of one plugin within one analysis run. */

export interface AnalysisPluginResult {
  pluginId: AnalysisPluginId
  /** Severity of this analysis (1 = harmless, 5 = critical); set by the plugin. */
  severity: AnalysisSeverity
  findings: AnalysisFinding[]
  /** Why the check could not run (for example, missing Kubernetes permissions). */
  unavailableReason?: string
}

/** A persisted analysis run of one cluster (context). */

export interface AnalysisRun {
  id: string
  context: string
  /** ISO timestamp of when the run started. */
  startedAt: string
  durationMs: number
  results: AnalysisPluginResult[]
}

/** Run metadata without the findings, for the history list. */

export interface AnalysisRunSummary {
  id: string
  context: string
  startedAt: string
  durationMs: number
  totalFindings: number
  /** Finding count per plugin id. */
  perPlugin: Record<string, number>
}

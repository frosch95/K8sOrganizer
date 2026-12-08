import type { AnalysisFinding, AnalysisPluginId, AnalysisPluginResult } from '@shared/ipc'

import type { ReactNode } from 'react'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import type { TFunction } from '../store/i18n'
import type { FlatKey } from './i18n'

/**
 * Display side of an analysis plugin: every plugin that can analyze the
 * cluster (main process) has a matching entry here that renders its result.
 * Matched by plugin id.
 */
export interface AnalysisDisplayPlugin {
  id: AnalysisPluginId
  titleKey: FlatKey
  descriptionKey: FlatKey
  /** Documentation of the problem this analysis detects (opened in the system browser). */
  docsUrl: string
  /** Renders the plugin's findings (the section body below the heading). */
  render: (result: AnalysisPluginResult, ctx: AnalysisRenderContext) => ReactNode
}

/** Documentation link per plugin id (kubernetes.io where possible). */
const DOCS_URLS: Record<AnalysisPluginId, string> = {
  'services-without-pods':
    'https://kubernetes.io/docs/concepts/services-networking/connect-applications-service/',
  'ingresses-without-service': 'https://kubernetes.io/docs/concepts/services-networking/ingress/',
  'unused-configmaps': 'https://kubernetes.io/docs/concepts/configuration/configmap/',
  'unused-secrets': 'https://kubernetes.io/docs/concepts/configuration/secret/',
  'pods-error-state':
    'https://kubernetes.io/docs/tasks/debug/debug-application/determine-reason-pod-failure/',
  'frequent-restarts':
    'https://kubernetes.io/docs/tasks/debug/debug-application/determine-reason-pod-failure/',
  'missing-resource-limits':
    'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
  'latest-image-tag': 'https://kubernetes.io/docs/concepts/containers/images/',
  'missing-health-probes':
    'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/',
  'selector-mismatch':
    'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#scaling-a-deployment',
  'service-targetport-mismatch':
    'https://kubernetes.io/docs/concepts/services-networking/service/#defining-a-service',
  'unused-serviceaccounts':
    'https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/',
  'pvc-not-bound': 'https://kubernetes.io/docs/concepts/storage/persistent-volumes/#claims',
  'unused-pvcs': 'https://kubernetes.io/docs/concepts/storage/persistent-volumes/#claims',
  'nodes-not-ready': 'https://kubernetes.io/docs/tasks/debug/debug-cluster/',
  'single-replica':
    'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#scaling-a-deployment',
  'missing-pdb': 'https://kubernetes.io/docs/tasks/run-application/configure-pdb/',
  'jobs-without-ttl': 'https://kubernetes.io/docs/concepts/workloads/controllers/ttlafterfinished/',
  'ingress-without-tls': 'https://kubernetes.io/docs/concepts/services-networking/ingress/#tls',
  'insecure-pod-spec': 'https://kubernetes.io/docs/concepts/security/pod-security-standards/',
  'rbac-wildcard': 'https://kubernetes.io/docs/reference/access-authn-authz/rbac/',
  'tls-cert-expiring': 'https://kubernetes.io/docs/concepts/services-networking/ingress/#tls',
  'warning-events':
    'https://kubernetes.io/docs/tasks/debug/debug-application/debug-application-introspection/',
  'unhealthy-rollouts':
    'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#deployment-status',
  'failed-jobs':
    'https://kubernetes.io/docs/concepts/workloads/controllers/job/#handling-pod-and-container-failures',
  'namespaces-without-networkpolicy':
    'https://kubernetes.io/docs/concepts/services-networking/network-policies/#default-policies',
  'risky-rbac-bindings': 'https://kubernetes.io/docs/concepts/security/rbac-good-practices/',
  'loadbalancer-without-address':
    'https://kubernetes.io/docs/concepts/services-networking/service/#loadbalancer',
  'hpa-problems': 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/',
  'resourcequota-near-limit': 'https://kubernetes.io/docs/concepts/policy/resource-quotas/',
  'cordoned-nodes':
    'https://kubernetes.io/docs/concepts/architecture/nodes/#manual-node-administration',
  'pods-stuck-terminating':
    'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination',
  'released-pvs': 'https://kubernetes.io/docs/concepts/storage/persistent-volumes/#reclaiming',
  'pods-without-controller':
    'https://kubernetes.io/docs/concepts/configuration/overview/#naked-pods-vs-replicasets-deployments-and-jobs',
  'ingress-conflicts':
    'https://kubernetes.io/docs/concepts/services-networking/ingress/#ingress-rules',
  'node-overcommit':
    'https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/',
}

export interface AnalysisRenderContext {
  t: TFunction
  /** Opens the affected resource in the resource browser. */
  onOpenFinding: (finding: AnalysisFinding) => void
}

/** Shared findings table used by the plugins' render functions. */
function FindingsTable({
  findings,
  t,
  onOpenFinding,
}: {
  findings: AnalysisFinding[]
  t: TFunction
  onOpenFinding: (finding: AnalysisFinding) => void
}) {
  return (
    <Table>
      <TableHeader>
        <tr>
          <TableHead>{t('analysis.colName')}</TableHead>
          <TableHead>{t('analysis.colNamespace')}</TableHead>
          <TableHead>{t('analysis.colMessage')}</TableHead>
        </tr>
      </TableHeader>
      <TableBody>
        {findings.map((f) => (
          <TableRow
            key={`${f.namespace ?? ''}/${f.name}/${f.message}`}
            className="cursor-pointer"
            onClick={() => onOpenFinding(f)}
          >
            <TableCell className="font-medium">{f.name}</TableCell>
            <TableCell>{f.namespace ?? '-'}</TableCell>
            <TableCell className="text-ink-2">{f.message}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/**
 * All display plugins, in display order. Every plugin id maps to the shared
 * findings table; the i18n keys are derived from the id.
 */
const PLUGIN_ORDER: AnalysisPluginId[] = [
  'services-without-pods',
  'ingresses-without-service',
  'unused-configmaps',
  'unused-secrets',
  'pods-error-state',
  'frequent-restarts',
  'missing-resource-limits',
  'latest-image-tag',
  'missing-health-probes',
  'selector-mismatch',
  'service-targetport-mismatch',
  'unused-serviceaccounts',
  'pvc-not-bound',
  'unused-pvcs',
  'nodes-not-ready',
  'single-replica',
  'missing-pdb',
  'jobs-without-ttl',
  'ingress-without-tls',
  'insecure-pod-spec',
  'rbac-wildcard',
  'tls-cert-expiring',
  'warning-events',
  'unhealthy-rollouts',
  'failed-jobs',
  'namespaces-without-networkpolicy',
  'risky-rbac-bindings',
  'loadbalancer-without-address',
  'hpa-problems',
  'resourcequota-near-limit',
  'cordoned-nodes',
  'pods-stuck-terminating',
  'released-pvs',
  'pods-without-controller',
  'ingress-conflicts',
  'node-overcommit',
]

export const ANALYSIS_DISPLAY_PLUGINS: AnalysisDisplayPlugin[] = PLUGIN_ORDER.map((id) => ({
  id,
  titleKey: `analysis.plugin.${id}.title` as FlatKey,
  descriptionKey: `analysis.plugin.${id}.desc` as FlatKey,
  docsUrl: DOCS_URLS[id],
  render: (result, ctx) => (
    <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
  ),
}))

export function displayPluginFor(id: string): AnalysisDisplayPlugin | undefined {
  return ANALYSIS_DISPLAY_PLUGINS.find((p) => p.id === id)
}

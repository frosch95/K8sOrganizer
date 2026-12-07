import type { AnalysisFinding, AnalysisPluginId, AnalysisSeverity } from '@shared/ipc'

import {
  type AnalysisInput,
  frequentRestarts,
  ingressesWithoutService,
  ingressWithoutTls,
  insecurePodSpec,
  jobsWithoutTtl,
  latestImageTag,
  missingHealthProbes,
  missingPdb,
  missingResourceLimits,
  nodesNotReady,
  podsInErrorState,
  pvcNotBound,
  rbacWildcard,
  selectorMismatch,
  serviceTargetPortMismatch,
  servicesWithoutPods,
  singleReplica,
  tlsCertsExpiring,
  unusedConfigMaps,
  unusedPvcs,
  unusedSecrets,
  unusedServiceAccounts,
  warningEvents,
} from './rules'

/**
 * One analysis plugin: an id (matched by the renderer's display component),
 * the severity of what it finds (1 = harmless, 5 = critical), and the analyze
 * function that turns the cluster lists into findings.
 */
export interface AnalysisPlugin {
  id: AnalysisPluginId
  severity: AnalysisSeverity
  analyze: (input: AnalysisInput) => AnalysisFinding[]
}

/**
 * All analysis plugins, in the order their results are displayed.
 * Severity assignment: 5 = broken/security-critical, 4 = major impact,
 * 3 = degraded, 2 = hygiene risk, 1 = harmless clutter.
 */
export const ANALYSIS_PLUGINS: AnalysisPlugin[] = [
  {
    id: 'services-without-pods',
    severity: 4,
    analyze: ({ services, pods }) => servicesWithoutPods(services, pods),
  },
  {
    id: 'ingresses-without-service',
    severity: 3,
    analyze: ({ ingresses, services }) => ingressesWithoutService(ingresses, services),
  },
  {
    id: 'unused-configmaps',
    severity: 1,
    analyze: ({ configmaps, pods }) => unusedConfigMaps(configmaps, pods),
  },
  {
    id: 'unused-secrets',
    severity: 2,
    analyze: ({ secrets, pods }) => unusedSecrets(secrets, pods),
  },
  {
    id: 'pods-error-state',
    severity: 5,
    analyze: ({ pods }) => podsInErrorState(pods),
  },
  {
    id: 'frequent-restarts',
    severity: 3,
    analyze: ({ pods }) => frequentRestarts(pods),
  },
  {
    id: 'missing-resource-limits',
    severity: 3,
    analyze: ({ pods }) => missingResourceLimits(pods),
  },
  {
    id: 'latest-image-tag',
    severity: 2,
    analyze: ({ pods }) => latestImageTag(pods),
  },
  {
    id: 'missing-health-probes',
    severity: 3,
    analyze: ({ deployments, statefulsets, daemonsets, replicasets }) =>
      missingHealthProbes([
        { resourceType: 'deployments', items: deployments },
        { resourceType: 'statefulsets', items: statefulsets },
        { resourceType: 'daemonsets', items: daemonsets },
        { resourceType: 'replicasets', items: replicasets },
      ]),
  },
  {
    id: 'selector-mismatch',
    severity: 5,
    analyze: ({ deployments, statefulsets, daemonsets, replicasets }) =>
      selectorMismatch([
        { resourceType: 'deployments', items: deployments },
        { resourceType: 'statefulsets', items: statefulsets },
        { resourceType: 'daemonsets', items: daemonsets },
        { resourceType: 'replicasets', items: replicasets },
      ]),
  },
  {
    id: 'service-targetport-mismatch',
    severity: 4,
    analyze: ({ services, pods }) => serviceTargetPortMismatch(services, pods),
  },
  {
    id: 'unused-serviceaccounts',
    severity: 2,
    analyze: ({ serviceaccounts, pods }) => unusedServiceAccounts(serviceaccounts, pods),
  },
  {
    id: 'pvc-not-bound',
    severity: 4,
    analyze: ({ persistentvolumeclaims, persistentvolumes }) =>
      pvcNotBound(persistentvolumeclaims, persistentvolumes),
  },
  {
    id: 'unused-pvcs',
    severity: 1,
    analyze: ({ persistentvolumeclaims, pods }) => unusedPvcs(persistentvolumeclaims, pods),
  },
  {
    id: 'nodes-not-ready',
    severity: 5,
    analyze: ({ nodes }) => nodesNotReady(nodes),
  },
  {
    id: 'single-replica',
    severity: 3,
    analyze: ({ deployments, statefulsets }) => [
      ...singleReplica({ resourceType: 'deployments', items: deployments }),
      ...singleReplica({ resourceType: 'statefulsets', items: statefulsets }),
    ],
  },
  {
    id: 'missing-pdb',
    severity: 2,
    analyze: ({ deployments, statefulsets, poddisruptionbudgets }) =>
      missingPdb(
        [
          { resourceType: 'deployments', items: deployments },
          { resourceType: 'statefulsets', items: statefulsets },
        ],
        poddisruptionbudgets,
      ),
  },
  {
    id: 'jobs-without-ttl',
    severity: 1,
    analyze: ({ jobs }) => jobsWithoutTtl(jobs),
  },
  {
    id: 'ingress-without-tls',
    severity: 3,
    analyze: ({ ingresses }) => ingressWithoutTls(ingresses),
  },
  {
    id: 'insecure-pod-spec',
    severity: 5,
    analyze: ({ pods }) => insecurePodSpec(pods),
  },
  {
    id: 'rbac-wildcard',
    severity: 4,
    analyze: ({ roles, clusterroles }) =>
      rbacWildcard([
        { resourceType: 'roles', items: roles },
        { resourceType: 'clusterroles', items: clusterroles },
      ]),
  },
  {
    id: 'tls-cert-expiring',
    severity: 4,
    analyze: ({ tlsSecrets }) => tlsCertsExpiring(tlsSecrets),
  },
  {
    id: 'warning-events',
    severity: 4,
    analyze: ({ events }) => warningEvents(events),
  },
]

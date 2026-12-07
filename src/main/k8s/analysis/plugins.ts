import type { AnalysisFinding, AnalysisPluginId } from '@shared/ipc'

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
  podsInErrorState,
  nodesNotReady,
  pvcNotBound,
  rbacWildcard,
  selectorMismatch,
  serviceTargetPortMismatch,
  singleReplica,
  servicesWithoutPods,
  tlsCertsExpiring,
  unusedConfigMaps,
  unusedPvcs,
  unusedSecrets,
  unusedServiceAccounts,
  warningEvents,
} from './rules'

/**
 * One analysis plugin: an id (matched by the renderer's display component)
 * plus the analyze function that turns the cluster lists into findings.
 */
export interface AnalysisPlugin {
  id: AnalysisPluginId
  analyze: (input: AnalysisInput) => AnalysisFinding[]
}

/** All analysis plugins, in the order their results are displayed. */
export const ANALYSIS_PLUGINS: AnalysisPlugin[] = [
  {
    id: 'services-without-pods',
    analyze: ({ services, pods }) => servicesWithoutPods(services, pods),
  },
  {
    id: 'ingresses-without-service',
    analyze: ({ ingresses, services }) => ingressesWithoutService(ingresses, services),
  },
  {
    id: 'unused-configmaps',
    analyze: ({ configmaps, pods }) => unusedConfigMaps(configmaps, pods),
  },
  {
    id: 'unused-secrets',
    analyze: ({ secrets, pods }) => unusedSecrets(secrets, pods),
  },
  {
    id: 'pods-error-state',
    analyze: ({ pods }) => podsInErrorState(pods),
  },
  {
    id: 'frequent-restarts',
    analyze: ({ pods }) => frequentRestarts(pods),
  },
  {
    id: 'missing-resource-limits',
    analyze: ({ pods }) => missingResourceLimits(pods),
  },
  {
    id: 'latest-image-tag',
    analyze: ({ pods }) => latestImageTag(pods),
  },
  {
    id: 'missing-health-probes',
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
    analyze: ({ services, pods }) => serviceTargetPortMismatch(services, pods),
  },
  {
    id: 'unused-serviceaccounts',
    analyze: ({ serviceaccounts, pods }) => unusedServiceAccounts(serviceaccounts, pods),
  },
  {
    id: 'pvc-not-bound',
    analyze: ({ persistentvolumeclaims, persistentvolumes }) =>
      pvcNotBound(persistentvolumeclaims, persistentvolumes),
  },
  {
    id: 'unused-pvcs',
    analyze: ({ persistentvolumeclaims, pods }) => unusedPvcs(persistentvolumeclaims, pods),
  },
  {
    id: 'nodes-not-ready',
    analyze: ({ nodes }) => nodesNotReady(nodes),
  },
  {
    id: 'single-replica',
    analyze: ({ deployments, statefulsets }) => [
      ...singleReplica({ resourceType: 'deployments', items: deployments }),
      ...singleReplica({ resourceType: 'statefulsets', items: statefulsets }),
    ],
  },
  {
    id: 'missing-pdb',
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
    analyze: ({ jobs }) => jobsWithoutTtl(jobs),
  },
  {
    id: 'ingress-without-tls',
    analyze: ({ ingresses }) => ingressWithoutTls(ingresses),
  },
  {
    id: 'insecure-pod-spec',
    analyze: ({ pods }) => insecurePodSpec(pods),
  },
  {
    id: 'rbac-wildcard',
    analyze: ({ roles, clusterroles }) =>
      rbacWildcard([
        { resourceType: 'roles', items: roles },
        { resourceType: 'clusterroles', items: clusterroles },
      ]),
  },
  {
    id: 'tls-cert-expiring',
    analyze: ({ tlsSecrets }) => tlsCertsExpiring(tlsSecrets),
  },
  {
    id: 'warning-events',
    analyze: ({ events }) => warningEvents(events),
  },
]

import type { AnalysisFinding, AnalysisPluginId, AnalysisSeverity } from '@shared/ipc'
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
import type { AnalysisInput } from './types'

/**
 * One analysis plugin: an id (matched by the renderer's display component),
 * the severity of what it finds (1 = harmless, 5 = critical), and the analyze
 * function that turns the cluster lists into findings.
 */
export interface AnalysisPlugin {
  id: AnalysisPluginId
  severity: AnalysisSeverity
  inputs: (keyof AnalysisInput)[]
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
    inputs: ['services', 'pods'],
    analyze: ({ services, pods }) => servicesWithoutPods(services, pods),
  },
  {
    id: 'ingresses-without-service',
    severity: 3,
    inputs: ['ingresses', 'services'],
    analyze: ({ ingresses, services }) => ingressesWithoutService(ingresses, services),
  },
  {
    id: 'unused-configmaps',
    severity: 1,
    inputs: ['configmaps', 'pods'],
    analyze: ({ configmaps, pods }) => unusedConfigMaps(configmaps, pods),
  },
  {
    id: 'unused-secrets',
    severity: 2,
    inputs: ['secrets', 'pods', 'serviceaccounts', 'ingresses'],
    analyze: ({ secrets, pods, serviceaccounts, ingresses }) =>
      unusedSecrets(secrets, pods, serviceaccounts, ingresses),
  },
  {
    id: 'pods-error-state',
    severity: 5,
    inputs: ['pods'],
    analyze: ({ pods }) => podsInErrorState(pods),
  },
  {
    id: 'frequent-restarts',
    severity: 3,
    inputs: ['pods'],
    analyze: ({ pods }) => frequentRestarts(pods),
  },
  {
    id: 'missing-resource-limits',
    severity: 3,
    inputs: ['pods'],
    analyze: ({ pods }) => missingResourceLimits(pods),
  },
  {
    id: 'latest-image-tag',
    severity: 2,
    inputs: ['pods'],
    analyze: ({ pods }) => latestImageTag(pods),
  },
  {
    id: 'missing-health-probes',
    severity: 3,
    inputs: ['deployments', 'statefulsets', 'daemonsets', 'replicasets'],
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
    inputs: ['deployments', 'statefulsets', 'daemonsets', 'replicasets'],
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
    inputs: ['services', 'pods'],
    analyze: ({ services, pods }) => serviceTargetPortMismatch(services, pods),
  },
  {
    id: 'unused-serviceaccounts',
    severity: 2,
    inputs: ['serviceaccounts', 'pods'],
    analyze: ({ serviceaccounts, pods }) => unusedServiceAccounts(serviceaccounts, pods),
  },
  {
    id: 'pvc-not-bound',
    severity: 4,
    inputs: ['persistentvolumeclaims', 'persistentvolumes'],
    analyze: ({ persistentvolumeclaims, persistentvolumes }) =>
      pvcNotBound(persistentvolumeclaims, persistentvolumes),
  },
  {
    id: 'unused-pvcs',
    severity: 1,
    inputs: ['persistentvolumeclaims', 'pods'],
    analyze: ({ persistentvolumeclaims, pods }) => unusedPvcs(persistentvolumeclaims, pods),
  },
  {
    id: 'nodes-not-ready',
    severity: 5,
    inputs: ['nodes'],
    analyze: ({ nodes }) => nodesNotReady(nodes),
  },
  {
    id: 'single-replica',
    severity: 3,
    inputs: ['deployments', 'statefulsets'],
    analyze: ({ deployments, statefulsets }) => [
      ...singleReplica({ resourceType: 'deployments', items: deployments }),
      ...singleReplica({ resourceType: 'statefulsets', items: statefulsets }),
    ],
  },
  {
    id: 'missing-pdb',
    severity: 2,
    inputs: ['deployments', 'statefulsets', 'poddisruptionbudgets'],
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
    inputs: ['jobs'],
    analyze: ({ jobs }) => jobsWithoutTtl(jobs),
  },
  {
    id: 'ingress-without-tls',
    severity: 3,
    inputs: ['ingresses'],
    analyze: ({ ingresses }) => ingressWithoutTls(ingresses),
  },
  {
    id: 'insecure-pod-spec',
    severity: 5,
    inputs: ['pods'],
    analyze: ({ pods }) => insecurePodSpec(pods),
  },
  {
    id: 'rbac-wildcard',
    severity: 4,
    inputs: ['roles', 'clusterroles'],
    analyze: ({ roles, clusterroles }) =>
      rbacWildcard([
        { resourceType: 'roles', items: roles },
        { resourceType: 'clusterroles', items: clusterroles },
      ]),
  },
  {
    id: 'tls-cert-expiring',
    severity: 4,
    inputs: ['tlsSecrets'],
    analyze: ({ tlsSecrets }) => tlsCertsExpiring(tlsSecrets),
  },
  {
    id: 'warning-events',
    severity: 4,
    inputs: ['events'],
    analyze: ({ events }) => warningEvents(events),
  },
  {
    id: 'unhealthy-rollouts',
    severity: 5,
    inputs: ['deployments', 'statefulsets', 'daemonsets'],
    analyze: ({ deployments, statefulsets, daemonsets }) =>
      unhealthyRollouts([
        { resourceType: 'deployments', items: deployments },
        { resourceType: 'statefulsets', items: statefulsets },
        { resourceType: 'daemonsets', items: daemonsets },
      ]),
  },
  {
    id: 'failed-jobs',
    severity: 4,
    inputs: ['jobs', 'cronjobs'],
    analyze: ({ jobs, cronjobs }) => failedJobs(jobs, cronjobs),
  },
  {
    id: 'namespaces-without-networkpolicy',
    severity: 4,
    inputs: ['pods', 'networkpolicies'],
    analyze: ({ pods, networkpolicies }) => namespacesWithoutNetworkPolicy(pods, networkpolicies),
  },
  {
    id: 'risky-rbac-bindings',
    severity: 5,
    inputs: ['rolebindings', 'clusterrolebindings', 'roles', 'clusterroles', 'serviceaccounts'],
    analyze: (input) => riskyRbacBindings(input),
  },
  {
    id: 'loadbalancer-without-address',
    severity: 4,
    inputs: ['services'],
    analyze: ({ services }) => loadBalancersWithoutAddress(services),
  },
  {
    id: 'hpa-problems',
    severity: 3,
    inputs: ['horizontalpodautoscalers', 'deployments', 'statefulsets', 'replicasets'],
    analyze: ({ horizontalpodautoscalers, deployments, statefulsets, replicasets }) =>
      hpaProblems(horizontalpodautoscalers, { deployments, statefulsets, replicasets }),
  },
  {
    id: 'resourcequota-near-limit',
    severity: 3,
    inputs: ['resourcequotas'],
    analyze: ({ resourcequotas }) => resourceQuotasNearLimit(resourcequotas),
  },
  {
    id: 'cordoned-nodes',
    severity: 3,
    inputs: ['nodes'],
    analyze: ({ nodes }) => cordonedNodes(nodes),
  },
  {
    id: 'pods-stuck-terminating',
    severity: 3,
    inputs: ['pods'],
    analyze: ({ pods }) => podsStuckTerminating(pods),
  },
  {
    id: 'released-pvs',
    severity: 2,
    inputs: ['persistentvolumes'],
    analyze: ({ persistentvolumes }) => releasedPersistentVolumes(persistentvolumes),
  },
  {
    id: 'pods-without-controller',
    severity: 2,
    inputs: ['pods'],
    analyze: ({ pods }) => podsWithoutController(pods),
  },
  {
    id: 'ingress-conflicts',
    severity: 3,
    inputs: ['ingresses'],
    analyze: ({ ingresses }) => ingressConflicts(ingresses),
  },
  {
    id: 'node-overcommit',
    severity: 3,
    inputs: ['nodes', 'pods'],
    analyze: ({ nodes, pods }) => nodeOvercommit(nodes, pods),
  },
]

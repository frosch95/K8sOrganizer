import type { AnalysisFinding } from '@shared/ipc'
import {
  asObject,
  conditionOf,
  labelSelectorCovers,
  metaOf,
  numberOr,
  ref,
  specOf,
  statusOf,
  templateLabelsOf,
  templateOf,
  unsupportedLabelSelectorOperators,
} from '../helpers'
import type { WorkloadList } from '../types'

/**
 * Workloads whose pod template containers have no liveness and/or readiness
 * probe. One finding per workload, listing container:probe pairs.
 */
export function missingHealthProbes(workloads: WorkloadList[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const template = templateOf(workload)
      const templateSpec = asObject(template.spec)
      const containers = Array.isArray(templateSpec.containers)
        ? templateSpec.containers.map(asObject)
        : []
      const missing: string[] = []
      for (const c of containers) {
        const name = typeof c.name === 'string' ? c.name : 'container'
        if (!c.livenessProbe) missing.push(`${name}: liveness`)
        if (!c.readinessProbe) missing.push(`${name}: readiness`)
      }
      if (missing.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `No health probes on: ${missing.join(', ')}`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Deployments and StatefulSets with a single replica (explicit or by default)
 * — a single point of failure during rollouts and node drains.
 */
export function singleReplica(
  workloads: Pick<WorkloadList, 'items'> & { resourceType: 'deployments' | 'statefulsets' },
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const workload of workloads.items) {
    const meta = metaOf(workload)
    if (!meta.name || !meta.namespace) continue
    const replicas = specOf(workload).replicas
    if (replicas === undefined || replicas === 1) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Single replica (${replicas === undefined ? 'default' : replicas}) — no redundancy`,
        ref: ref(workloads.resourceType, meta),
      })
    }
  }
  return findings
}

/**
 * Multi-replica Deployments/StatefulSets without a PodDisruptionBudget whose
 * selector covers their pod template labels — a node drain can kill all
 * replicas at once.
 */
export function missingPdb(
  workloads: (Pick<WorkloadList, 'items'> & { resourceType: 'deployments' | 'statefulsets' })[],
  poddisruptionbudgets: unknown[],
): AnalysisFinding[] {
  const pdbsByNamespace = new Map<string, Record<string, unknown>[]>()
  for (const pdb of poddisruptionbudgets) {
    const meta = metaOf(pdb)
    if (!meta.name || !meta.namespace) continue
    const list = pdbsByNamespace.get(meta.namespace) ?? []
    list.push(asObject(specOf(pdb).selector))
    pdbsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const replicas = specOf(workload).replicas
      if (typeof replicas !== 'number' || replicas <= 1) continue
      const templateLabels = templateLabelsOf(workload)
      const selectors = pdbsByNamespace.get(meta.namespace) ?? []
      const covered = selectors.some(
        (sel) => Object.keys(sel).length > 0 && labelSelectorCovers(sel, templateLabels),
      )
      if (!covered) {
        const unsupported = [
          ...new Set(selectors.flatMap(unsupportedLabelSelectorOperators)),
        ].sort()
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `${replicas} replicas but no PodDisruptionBudget covers the pod template labels${
            unsupported.length > 0
              ? ` (unsupported selector operator(s): ${unsupported.join(', ')})`
              : ''
          }`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Workloads whose spec.selector does not match the labels of their own pod
 * template — such a workload can never roll out its pods (kube-linter:
 * mismatching-selector).
 */
export function selectorMismatch(workloads: WorkloadList[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const spec = specOf(workload)
      const selector = spec.selector
      if (!selector || typeof selector !== 'object' || Array.isArray(selector)) continue
      const templateLabels = templateLabelsOf(workload)
      if (!labelSelectorCovers(selector, templateLabels)) {
        const unsupported = [...new Set(unsupportedLabelSelectorOperators(selector))].sort()
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Selector ${JSON.stringify(selector)} does not match template labels ${JSON.stringify(templateLabels)}${
            unsupported.length > 0
              ? ` (unsupported selector operator(s): ${unsupported.join(', ')})`
              : ''
          }`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Deployments, StatefulSets and DaemonSets that are not fully available:
 * fewer ready pods than desired, or a Deployment whose rollout exceeded its
 * progress deadline. Workloads scaled to zero are skipped.
 */
export function unhealthyRollouts(
  workloads: (Pick<WorkloadList, 'items'> & {
    resourceType: 'deployments' | 'statefulsets' | 'daemonsets'
  })[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const status = statusOf(workload)
      const problems: string[] = []
      if (resourceType === 'daemonsets') {
        const desired = numberOr(status.desiredNumberScheduled, 0)
        const ready = numberOr(status.numberReady, 0)
        if (desired > 0 && ready < desired) problems.push(`${ready}/${desired} pods ready`)
        const misscheduled = numberOr(status.numberMisscheduled, 0)
        if (misscheduled > 0) problems.push(`${misscheduled} pods misscheduled`)
      } else {
        const desired = numberOr(specOf(workload).replicas, 1)
        const ready = numberOr(status.readyReplicas, 0)
        if (desired > 0 && ready < desired) problems.push(`${ready}/${desired} replicas ready`)
      }
      if (resourceType === 'deployments') {
        const progressing = conditionOf(workload, 'Progressing')
        if (progressing?.status === 'False' && progressing.reason === 'ProgressDeadlineExceeded') {
          problems.push('rollout exceeded its progress deadline')
        }
      }
      if (problems.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: problems.join(', '),
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

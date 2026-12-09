import type { AnalysisFinding } from '@shared/ipc'

import { asObject, isActivePod, metaOf, parseQuantity, ref, specOf, statusOf } from '../helpers'

/**
 * Nodes that are NotReady or under resource pressure (MemoryPressure,
 * DiskPressure, PIDPressure) — workloads on them are at risk.
 */
export function nodesNotReady(nodes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    if (!meta.name) continue
    const rawConditions = statusOf(node).conditions
    const conditions = Array.isArray(rawConditions) ? rawConditions.map(asObject) : []
    const problems: string[] = []
    for (const c of conditions) {
      const type = typeof c.type === 'string' ? c.type : ''
      const status = typeof c.status === 'string' ? c.status : ''
      if (type === 'Ready' && status !== 'True') problems.push('NotReady')
      if (
        (type === 'MemoryPressure' || type === 'DiskPressure' || type === 'PIDPressure') &&
        status === 'True'
      ) {
        problems.push(type)
      }
    }
    if (problems.length > 0) {
      findings.push({
        name: meta.name,
        message: problems.join(', '),
        ref: ref('nodes', meta),
      })
    }
  }
  return findings
}

/**
 * Nodes marked unschedulable (cordoned), e.g. left over after maintenance —
 * no new pods are placed on them.
 */
export function cordonedNodes(nodes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    if (!meta.name || specOf(node).unschedulable !== true) continue
    findings.push({
      name: meta.name,
      message: 'Node is cordoned (unschedulable) — no new pods are scheduled on it',
      ref: ref('nodes', meta),
    })
  }
  return findings
}

/** Quota usage (used/hard) from which a resource counts as nearly exhausted. */
const QUOTA_USAGE_THRESHOLD = 0.9

/**
 * ResourceQuotas where at least one resource is at 90% or more of its hard
 * limit — new pods, PVCs or objects in the namespace will soon be rejected.
 */
export function resourceQuotasNearLimit(resourcequotas: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const quota of resourcequotas) {
    const meta = metaOf(quota)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(quota)
    const hard = asObject(status.hard)
    const used = asObject(status.used)
    const exhausted: string[] = []
    for (const [resource, hardValue] of Object.entries(hard)) {
      const limit = parseQuantity(hardValue)
      const usage = parseQuantity(used[resource])
      if (limit === undefined || usage === undefined || limit <= 0) continue
      if (usage / limit >= QUOTA_USAGE_THRESHOLD) {
        exhausted.push(
          `${resource} ${String(used[resource])}/${String(hardValue)} (${Math.round((usage / limit) * 100)}%)`,
        )
      }
    }
    if (exhausted.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Nearly exhausted: ${exhausted.join(', ')}`,
        ref: ref('resourcequotas', meta),
      })
    }
  }
  return findings
}

/** Limit-to-allocatable ratios above which a node counts as overcommitted. */
const OVERCOMMIT_RATIO = { cpu: 2, memory: 1.5 } as const

/**
 * Nodes where the summed container limits of their active pods far exceed
 * the allocatable capacity (CPU > 200%, memory > 150%). Under load such
 * nodes throttle CPU and OOM-kill or evict pods.
 */
export function nodeOvercommit(nodes: unknown[], pods: unknown[]): AnalysisFinding[] {
  const limits = new Map<string, { cpu: number; memory: number }>()
  for (const pod of pods) {
    const nodeName = specOf(pod).nodeName
    if (typeof nodeName !== 'string' || !nodeName || !isActivePod(pod)) continue
    const sum = limits.get(nodeName) ?? { cpu: 0, memory: 0 }
    const containers = specOf(pod).containers
    for (const c of Array.isArray(containers) ? containers.map(asObject) : []) {
      const lim = asObject(asObject(c.resources).limits)
      sum.cpu += parseQuantity(lim.cpu) ?? 0
      sum.memory += parseQuantity(lim.memory) ?? 0
    }
    limits.set(nodeName, sum)
  }
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    const sum = limits.get(meta.name)
    if (!meta.name || !sum) continue
    const allocatable = asObject(statusOf(node).allocatable)
    const problems: string[] = []
    const cpu = parseQuantity(allocatable.cpu)
    if (cpu && sum.cpu / cpu > OVERCOMMIT_RATIO.cpu) {
      problems.push(
        `CPU limits ${sum.cpu.toFixed(1)} of ${cpu.toFixed(1)} cores (${Math.round((sum.cpu / cpu) * 100)}%)`,
      )
    }
    const memory = parseQuantity(allocatable.memory)
    if (memory && sum.memory / memory > OVERCOMMIT_RATIO.memory) {
      const gi = (n: number) => `${(n / 2 ** 30).toFixed(1)}Gi`
      problems.push(
        `memory limits ${gi(sum.memory)} of ${gi(memory)} (${Math.round((sum.memory / memory) * 100)}%)`,
      )
    }
    if (problems.length > 0) {
      findings.push({ name: meta.name, message: problems.join(', '), ref: ref('nodes', meta) })
    }
  }
  return findings
}

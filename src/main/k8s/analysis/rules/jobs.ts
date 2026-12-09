import type { AnalysisFinding } from '@shared/ipc'

import {
  asObject,
  conditionOf,
  metaOf,
  numberOr,
  ref,
  specOf,
  statusOf,
  templateOf,
  timeMs,
} from '../helpers'

/**
 * Jobs without spec.ttlSecondsAfterFinished — finished job objects and their
 * pods accumulate in the cluster forever (kube-linter: job-ttl-seconds-after-finished).
 */
export function jobsWithoutTtl(jobs: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const job of jobs) {
    const meta = metaOf(job)
    if (!meta.name || !meta.namespace) continue
    if (specOf(job).ttlSecondsAfterFinished === undefined) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No ttlSecondsAfterFinished — finished job objects accumulate',
        ref: ref('jobs', meta),
      })
    }
  }
  return findings
}

/**
 * Jobs that failed (Failed condition, e.g. BackoffLimitExceeded) and CronJobs
 * that are suspended or whose last scheduled run did not succeed.
 */
export function failedJobs(jobs: unknown[], cronjobs: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const job of jobs) {
    const meta = metaOf(job)
    if (!meta.name || !meta.namespace) continue
    const failed = conditionOf(job, 'Failed')
    if (failed?.status !== 'True') continue
    const reason = typeof failed.reason === 'string' && failed.reason ? failed.reason : ''
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: `Job failed${reason ? ` (${reason})` : ''}`,
      ref: ref('jobs', meta),
    })
  }
  for (const cronjob of cronjobs) {
    const meta = metaOf(cronjob)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(cronjob)
    const problems: string[] = []
    if (specOf(cronjob).suspend === true) problems.push('Suspended')
    const lastSchedule = timeMs(status.lastScheduleTime)
    const lastSuccess = timeMs(status.lastSuccessfulTime)
    const active = Array.isArray(status.active) && status.active.length > 0
    // The latest run is finished but did not succeed after it was scheduled.
    if (lastSchedule !== undefined && !active && (lastSuccess ?? 0) < lastSchedule) {
      problems.push(
        lastSuccess === undefined
          ? 'No successful run yet'
          : `Last run failed; last success ${new Date(lastSuccess).toISOString()}`,
      )
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join(', '),
        ref: ref('cronjobs', meta),
      })
    }
  }
  return findings
}

const HPA_TARGET_KINDS: Record<string, 'deployments' | 'statefulsets' | 'replicasets'> = {
  Deployment: 'deployments',
  StatefulSet: 'statefulsets',
  ReplicaSet: 'replicasets',
}

/**
 * HorizontalPodAutoscalers that cannot do their job: the scale target does
 * not exist, scaling is inactive (e.g. metrics unavailable) or impossible,
 * the HPA is pinned at maxReplicas, or a utilization target refers to a
 * resource that some target containers don't request.
 */
export function hpaProblems(
  hpas: unknown[],
  targets: Record<'deployments' | 'statefulsets' | 'replicasets', unknown[]>,
): AnalysisFinding[] {
  const index = new Map<string, unknown>()
  for (const [resourceType, items] of Object.entries(targets)) {
    for (const item of items) {
      const meta = metaOf(item)
      index.set(`${resourceType}/${meta.namespace}/${meta.name}`, item)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const hpa of hpas) {
    const meta = metaOf(hpa)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(hpa)
    const problems: string[] = []
    const targetRef = asObject(spec.scaleTargetRef)
    const kind = typeof targetRef.kind === 'string' ? targetRef.kind : ''
    const targetName = typeof targetRef.name === 'string' ? targetRef.name : ''
    const targetType = HPA_TARGET_KINDS[kind]
    const target = targetType
      ? index.get(`${targetType}/${meta.namespace}/${targetName}`)
      : undefined
    if (targetType && target === undefined)
      problems.push(`target ${kind} "${targetName}" not found`)

    for (const type of ['AbleToScale', 'ScalingActive']) {
      const c = conditionOf(hpa, type)
      if (c?.status === 'False') {
        const reason = typeof c.reason === 'string' && c.reason ? ` (${c.reason})` : ''
        problems.push(`${type === 'AbleToScale' ? 'unable to scale' : 'scaling inactive'}${reason}`)
      }
    }
    const max = numberOr(spec.maxReplicas, 0)
    const current = numberOr(statusOf(hpa).currentReplicas, 0)
    if (max > 0 && current >= max) problems.push(`at maxReplicas (${max})`)

    if (target !== undefined) {
      const podSpec = specOf(templateOf(target))
      const containers = Array.isArray(podSpec.containers) ? podSpec.containers.map(asObject) : []
      const metrics = Array.isArray(spec.metrics) ? spec.metrics.map(asObject) : []
      for (const m of metrics) {
        const resource = asObject(m.resource)
        const name = typeof resource.name === 'string' ? resource.name : ''
        if (m.type !== 'Resource' || asObject(resource.target).type !== 'Utilization') continue
        const missing = containers
          .filter((c) => !asObject(asObject(c.resources).requests)[name])
          .map((c) => (typeof c.name === 'string' ? c.name : 'container'))
        if (missing.length > 0) {
          problems.push(`${name} utilization target but no ${name} request: ${missing.join(', ')}`)
        }
      }
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join('; '),
        ref: ref('horizontalpodautoscalers', meta),
      })
    }
  }
  return findings
}

import type { AnalysisFinding } from '@shared/ipc'

import {
  allContainersOf,
  asObject,
  conditionOf,
  containerImagesOf,
  containerStatusesOf,
  isActivePod,
  metaOf,
  ref,
  SYSTEM_NAMESPACES,
  statusOf,
  timeMs,
  waitingReasonOf,
} from '../helpers'

/** Waiting reasons that always indicate a broken pod. */
const POD_ERROR_WAITING_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
])

/**
 * Pods using an unpinned image: no tag at all (implicitly latest) or the
 * mutable `latest` tag. One finding per pod, listing the images.
 */
export function latestImageTag(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const unpinned = containerImagesOf(pod).filter((image) => {
      const lastSegment = image.split('/').pop() ?? image
      const tag = lastSegment.includes(':') ? lastSegment.split(':')[1] : undefined
      return tag === undefined || tag === 'latest'
    })
    if (unpinned.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Unpinned image (no tag or latest): ${unpinned.join(', ')}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/**
 * Pods whose containers miss resource requests or limits (noisy-neighbor and
 * scheduling risk). One finding per pod, listing the missing fields.
 */
export function missingResourceLimits(pods: unknown[]): AnalysisFinding[] {
  const fields = [
    ['requests', 'cpu'],
    ['requests', 'memory'],
    ['limits', 'cpu'],
    ['limits', 'memory'],
  ] as const
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const missing: string[] = []
    for (const c of allContainersOf(pod)) {
      const name = typeof c.name === 'string' ? c.name : 'container'
      const resources = asObject(c.resources)
      for (const [group, field] of fields) {
        const g = asObject(resources[group])
        if (!g[field]) missing.push(`${name}: ${group}.${field}`)
      }
    }
    if (missing.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Missing resource settings: ${missing.join(', ')}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/** Restart count from which a container is considered unstable. */
const RESTART_COUNT_THRESHOLD = 5

/**
 * Pods whose containers restart frequently (>= threshold) or were last
 * terminated by OOMKilled — usually a too-tight memory limit.
 */
export function frequentRestarts(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    for (const cs of containerStatusesOf(pod)) {
      const name = typeof cs.name === 'string' ? cs.name : 'container'
      const restartCount = typeof cs.restartCount === 'number' ? cs.restartCount : 0
      const terminated = asObject(asObject(cs.lastState).terminated)
      const termReason = typeof terminated.reason === 'string' ? terminated.reason : ''
      if (termReason === 'OOMKilled') {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Container "${name}" was OOMKilled (memory limit too low?)`,
          ref: ref('pods', meta),
        })
        break
      }
      if (restartCount >= RESTART_COUNT_THRESHOLD) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Container "${name}" restarted ${restartCount} times`,
          ref: ref('pods', meta),
        })
        break
      }
    }
  }
  return findings
}

/** Pending pods younger than this are considered to be starting normally. */
const PENDING_GRACE_MS = 5 * 60 * 1000

/**
 * Pods in a broken state: phase Failed, a container stuck in a known error
 * waiting reason (CrashLoopBackOff, ImagePullBackOff, ...), or Pending while
 * unschedulable or for longer than five minutes. Pods that just started and
 * are still pending (e.g. during a rollout) are not flagged.
 */
export function podsInErrorState(pods: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(pod)
    const phase = typeof status.phase === 'string' ? status.phase : ''
    const waiting = waitingReasonOf(pod)
    if (phase === 'Failed') {
      const reason = typeof status.reason === 'string' ? status.reason : ''
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Pod phase Failed${reason ? ` (${reason})` : ''}`,
        ref: ref('pods', meta),
      })
    } else if (phase === 'Pending') {
      const scheduled = conditionOf(pod, 'PodScheduled')
      const unschedulable = scheduled?.status === 'False' && scheduled.reason === 'Unschedulable'
      const created = timeMs(asObject(asObject(pod).metadata).creationTimestamp)
      const stale = created === undefined || now - created >= PENDING_GRACE_MS
      const broken = waiting !== undefined && POD_ERROR_WAITING_REASONS.has(waiting)
      if (!unschedulable && !stale && !broken) continue
      const reason = unschedulable ? 'Unschedulable' : waiting
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: reason ? `Pending (${reason})` : 'Pending',
        ref: ref('pods', meta),
      })
    } else if (waiting && POD_ERROR_WAITING_REASONS.has(waiting)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Container waiting: ${waiting}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/** Pods terminating longer than this are considered stuck. */
const TERMINATING_GRACE_MS = 10 * 60 * 1000

/**
 * Pods that have been terminating for more than ten minutes (deletion
 * timestamp set) — usually blocked by a finalizer or an unreachable node.
 */
export function podsStuckTerminating(pods: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const deletedAt = timeMs(asObject(asObject(pod).metadata).deletionTimestamp)
    if (deletedAt === undefined || now - deletedAt < TERMINATING_GRACE_MS) continue
    const minutes = Math.floor((now - deletedAt) / 60000)
    const finalizers = asObject(asObject(pod).metadata).finalizers
    const blockers = Array.isArray(finalizers) && finalizers.length > 0
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: `Terminating for ${minutes} min${blockers ? ` (finalizers: ${finalizers.join(', ')})` : ''}`,
      ref: ref('pods', meta),
    })
  }
  return findings
}

/**
 * Active pods without ownerReferences ("naked" pods): nothing recreates them
 * when they are deleted, evicted or their node fails. Static/mirror pods
 * (kubernetes.io/config.mirror) and control-plane namespaces are skipped.
 */
export function podsWithoutController(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace || SYSTEM_NAMESPACES.has(meta.namespace)) continue
    if (!isActivePod(pod) || meta.annotations['kubernetes.io/config.mirror']) continue
    const owners = asObject(asObject(pod).metadata).ownerReferences
    if (Array.isArray(owners) && owners.length > 0) continue
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: 'No owning controller — the pod is not recreated if it is deleted or its node fails',
      ref: ref('pods', meta),
    })
  }
  return findings
}

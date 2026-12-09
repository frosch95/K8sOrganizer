export interface ContainerStatusInfo {
  name: string
  image: string
  ready: boolean
  restartCount: number
  state: 'waiting' | 'running' | 'terminated' | 'unknown'
  reason?: string
  message?: string
  exitCode?: number
  startedAt?: string
  finishedAt?: string
  lastState?: string
  lastReason?: string
}

/** Coerce a value that may be a Date (from the k8s client deserializer) to string. */
const dateStr = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Per-container status extracted from a pod's status.containerStatuses. */
export function containerStatusesOf(item: unknown): ContainerStatusInfo[] {
  const pod = item as {
    spec?: { containers?: { name?: string; image?: string }[] }
    status?: {
      containerStatuses?: {
        name?: string
        image?: string
        ready?: boolean
        restartCount?: number
        state?: Record<string, unknown>
        lastState?: Record<string, unknown>
      }[]
    }
  }
  const specs = pod.spec?.containers ?? []
  const statuses = pod.status?.containerStatuses ?? []
  return specs.map((spec) => {
    const s = statuses.find((cs) => cs.name === spec.name)
    const state = s?.state ?? {}
    const lastState = s?.lastState ?? {}
    let stateKey: ContainerStatusInfo['state'] = 'unknown'
    let reason: string | undefined
    let message: string | undefined
    let exitCode: number | undefined
    let startedAt: string | undefined
    let finishedAt: string | undefined
    if (state.running) {
      stateKey = 'running'
      startedAt = dateStr((state.running as { startedAt?: unknown }).startedAt)
    } else if (state.waiting) {
      stateKey = 'waiting'
      reason = (state.waiting as { reason?: string }).reason
      message = (state.waiting as { message?: string }).message
    } else if (state.terminated) {
      stateKey = 'terminated'
      const term = state.terminated as {
        reason?: string
        message?: string
        exitCode?: number
        startedAt?: unknown
        finishedAt?: unknown
      }
      reason = term.reason
      message = term.message
      exitCode = term.exitCode
      startedAt = dateStr(term.startedAt)
      finishedAt = dateStr(term.finishedAt)
    }
    let lastStateLabel: string | undefined
    let lastReason: string | undefined
    if (lastState.running) lastStateLabel = 'running'
    else if (lastState.waiting) {
      lastStateLabel = 'waiting'
      lastReason = (lastState.waiting as { reason?: string }).reason
    } else if (lastState.terminated) {
      lastStateLabel = 'terminated'
      lastReason = (lastState.terminated as { reason?: string }).reason
    }
    return {
      name: spec.name ?? '',
      image: s?.image ?? spec.image ?? '',
      ready: s?.ready ?? false,
      restartCount: s?.restartCount ?? 0,
      state: stateKey,
      reason,
      message,
      exitCode,
      startedAt,
      finishedAt,
      lastState: lastStateLabel,
      lastReason,
    }
  })
}

/** Display health of one container, mapped to the status colors. */
export type ContainerHealth = 'ok' | 'warn' | 'error' | 'done' | 'unknown'

export interface PodContainerSummary {
  /** Containers reporting ready (kubectl's READY numerator). */
  ready: number
  /** Regular containers in the spec (init containers are not counted, as in kubectl). */
  total: number
  /** Sum of all container restarts. */
  restarts: number
  containers: (ContainerStatusInfo & { health: ContainerHealth })[]
}

/** Waiting reasons that will not resolve on their own. */
const FAILING_WAIT_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'ErrImageNeverPull',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
])

export function containerHealth(c: ContainerStatusInfo): ContainerHealth {
  switch (c.state) {
    case 'running':
      return c.ready ? 'ok' : 'warn'
    case 'waiting':
      return c.reason && FAILING_WAIT_REASONS.has(c.reason) ? 'error' : 'warn'
    case 'terminated':
      return c.exitCode === 0 || c.reason === 'Completed' ? 'done' : 'error'
    default:
      return 'unknown'
  }
}

export function podContainerSummary(pod: unknown): PodContainerSummary {
  const containers = containerStatusesOf(pod).map((c) => ({ ...c, health: containerHealth(c) }))
  return {
    ready: containers.filter((c) => c.ready).length,
    total: containers.length,
    restarts: containers.reduce((sum, c) => sum + c.restartCount, 0),
    containers,
  }
}

const STATE_LABEL: Record<ContainerStatusInfo['state'], string> = {
  running: 'Running',
  waiting: 'Waiting',
  terminated: 'Terminated',
  unknown: 'Unknown',
}

/** One-line description for tooltips, e.g. "web: Waiting (CrashLoopBackOff), 4 restarts". */
export function describeContainer(c: ContainerStatusInfo): string {
  let text = `${c.name}: ${STATE_LABEL[c.state]}`
  if (c.state === 'running') {
    text += c.ready ? ', ready' : ', not ready'
  } else {
    const details = [c.reason, c.exitCode !== undefined ? `exit ${c.exitCode}` : undefined].filter(
      Boolean,
    )
    if (details.length > 0) text += ` (${details.join(', ')})`
  }
  if (c.restartCount > 0) {
    text += `, ${c.restartCount} restart${c.restartCount === 1 ? '' : 's'}`
  }
  return text
}

import { type ContainerStatusInfo, containerStatusesOf } from './overview'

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

import { describe, expect, it } from 'vitest'

import {
  containerHealth,
  containerStatusesOf,
  describeContainer,
  podContainerSummary,
} from './pod-containers'

const pod = (
  containers: string[],
  statuses: Record<string, unknown>[],
): Record<string, unknown> => ({
  spec: { containers: containers.map((name) => ({ name, image: `${name}:1` })) },
  status: { containerStatuses: statuses },
})

describe('podContainerSummary', () => {
  it('counts ready containers and sums restarts', () => {
    const s = podContainerSummary(
      pod(
        ['web', 'sidecar', 'db'],
        [
          { name: 'web', ready: true, restartCount: 0, state: { running: {} } },
          { name: 'sidecar', ready: false, restartCount: 2, state: { running: {} } },
          {
            name: 'db',
            ready: false,
            restartCount: 5,
            state: { waiting: { reason: 'CrashLoopBackOff' } },
          },
        ],
      ),
    )
    expect(s.ready).toBe(1)
    expect(s.total).toBe(3)
    expect(s.restarts).toBe(7)
    expect(s.containers.map((c) => c.health)).toEqual(['ok', 'warn', 'error'])
  })

  it('treats containers without a status yet as unknown', () => {
    const s = podContainerSummary(pod(['web'], []))
    expect(s).toMatchObject({ ready: 0, total: 1, restarts: 0 })
    expect(s.containers[0].health).toBe('unknown')
  })

  it('handles a pod without spec or status', () => {
    expect(podContainerSummary({})).toMatchObject({ ready: 0, total: 0, restarts: 0 })
  })
})

describe('containerHealth', () => {
  const base = { name: 'c', image: 'i', ready: false, restartCount: 0 }

  it('classifies waiting reasons', () => {
    expect(containerHealth({ ...base, state: 'waiting', reason: 'ContainerCreating' })).toBe('warn')
    expect(containerHealth({ ...base, state: 'waiting', reason: 'ImagePullBackOff' })).toBe('error')
    expect(containerHealth({ ...base, state: 'waiting', reason: 'ErrImagePull' })).toBe('error')
  })

  it('classifies terminated containers by exit code', () => {
    expect(containerHealth({ ...base, state: 'terminated', exitCode: 0 })).toBe('done')
    expect(containerHealth({ ...base, state: 'terminated', exitCode: 137 })).toBe('error')
  })
})

describe('describeContainer', () => {
  const base = { name: 'web', image: 'i', ready: false, restartCount: 0 }

  it('describes state, reason, exit code and restarts', () => {
    expect(describeContainer({ ...base, ready: true, state: 'running' })).toBe(
      'web: Running, ready',
    )
    expect(describeContainer({ ...base, state: 'running' })).toBe('web: Running, not ready')
    expect(
      describeContainer({ ...base, state: 'waiting', reason: 'CrashLoopBackOff', restartCount: 4 }),
    ).toBe('web: Waiting (CrashLoopBackOff), 4 restarts')
    expect(
      describeContainer({ ...base, state: 'terminated', reason: 'OOMKilled', exitCode: 137 }),
    ).toBe('web: Terminated (OOMKilled, exit 137)')
    expect(describeContainer({ ...base, state: 'unknown', restartCount: 1 })).toBe(
      'web: Unknown, 1 restart',
    )
  })
})

describe('containerStatusesOf', () => {
  it('converts Date timestamps to ISO strings', () => {
    const startedAt = new Date('2026-12-01T10:30:00Z')
    const finishedAt = new Date('2026-12-01T11:00:00Z')
    const statuses = containerStatusesOf({
      spec: { containers: [{ name: 'app', image: 'nginx' }] },
      status: {
        containerStatuses: [
          {
            name: 'app',
            image: 'nginx',
            ready: false,
            restartCount: 1,
            state: {
              terminated: { reason: 'Error', exitCode: 1, startedAt, finishedAt },
            },
          },
        ],
      },
    })
    expect(statuses).toHaveLength(1)
    expect(statuses[0].state).toBe('terminated')
    expect(statuses[0].exitCode).toBe(1)
    expect(statuses[0].startedAt).toBe('2026-12-01T10:30:00.000Z')
    expect(statuses[0].finishedAt).toBe('2026-12-01T11:00:00.000Z')
  })

  it('extracts running state with Date startedAt', () => {
    const startedAt = new Date('2026-12-01T10:30:00Z')
    const statuses = containerStatusesOf({
      spec: { containers: [{ name: 'app', image: 'nginx' }] },
      status: {
        containerStatuses: [
          {
            name: 'app',
            image: 'nginx',
            ready: true,
            restartCount: 0,
            state: { running: { startedAt } },
          },
        ],
      },
    })
    expect(statuses[0].state).toBe('running')
    expect(statuses[0].startedAt).toBe('2026-12-01T10:30:00.000Z')
  })
})

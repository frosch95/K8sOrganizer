import { describe, expect, it } from 'vitest'
import { overviewSections } from './overview'

describe('overviewSections', () => {
  it('always starts with a metadata section containing name', () => {
    const sections = overviewSections('pods', {
      metadata: { name: 'web-1', namespace: 'default', creationTimestamp: '2026-11-28T10:00:00Z' },
    })
    expect(sections[0].title).toBe('Metadata')
    expect(sections[0].entries.map((e) => e.label)).toContain('Name')
    expect(sections[0].entries.find((e) => e.label === 'Name')?.value).toBe('web-1')
  })

  it('shows pod-specific details', () => {
    const sections = overviewSections('pods', {
      metadata: { name: 'web-1', namespace: 'default' },
      spec: { nodeName: 'node-1', containers: [{ name: 'app', image: 'nginx:1.25' }] },
      status: { phase: 'Running', podIP: '10.0.0.5', containerStatuses: [{ restartCount: 2 }] },
    })
    const details = sections.find((s) => s.title === 'Details')
    expect(details).toBeDefined()
    expect(details?.entries.find((e) => e.label === 'Phase')?.value).toBe('Running')
    expect(details?.entries.find((e) => e.label === 'Node')?.value).toBe('node-1')
    expect(details?.entries.find((e) => e.label === 'Restarts')?.value).toBe('2')
    expect(details?.entries.find((e) => e.label === 'Containers')?.value).toContain('nginx:1.25')
  })

  it('shows deployment replica counts', () => {
    const sections = overviewSections('deployments', {
      metadata: { name: 'web' },
      spec: { replicas: 3 },
      status: { readyReplicas: 2, replicas: 3, availableReplicas: 2 },
    })
    const details = sections.find((s) => s.title === 'Details')
    expect(details?.entries.find((e) => e.label === 'Replicas')?.value).toBe('2/3')
  })

  it('falls back to raw spec/status sections for unknown types', () => {
    const sections = overviewSections('somethingcustom', {
      metadata: { name: 'x' },
      spec: { foo: 'bar' },
      status: { ready: true },
    })
    expect(sections.map((s) => s.title)).toContain('Spec')
    expect(sections.map((s) => s.title)).toContain('Status')
  })

  it('lists labels as their own section', () => {
    const sections = overviewSections('services', {
      metadata: { name: 'svc', labels: { app: 'web' } },
    })
    const labels = sections.find((s) => s.title === 'Labels')
    expect(labels?.entries).toEqual([{ label: 'app', value: 'web' }])
  })

  // The @kubernetes/client-node deserializer converts date-time fields to
  // real Date objects. React cannot render a Date as a child, so the
  // overview must stringify them.
  it('stringifies Date objects instead of returning them raw', () => {
    const date = new Date('2026-12-01T10:30:00Z')
    const sections = overviewSections('pods', {
      metadata: { name: 'web-1', creationTimestamp: date },
    })
    const created = sections[0].entries.find((e) => e.label === 'Created')
    expect(created?.value).toBe('2026-12-01T10:30:00.000Z')
    expect(typeof created?.value).toBe('string')
  })
})

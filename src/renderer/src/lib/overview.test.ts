import { describe, expect, it } from 'vitest'
import { overviewHeader, overviewSections } from './overview'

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
})

describe('overviewHeader', () => {
  it('returns name, status badge and up to 4 kpis', () => {
    const header = overviewHeader('pods', {
      metadata: { name: 'web-1' },
      status: { phase: 'Running', podIP: '10.0.0.5', containerStatuses: [{ restartCount: 1 }] },
      spec: { nodeName: 'node-1' },
    })
    expect(header.name).toBe('web-1')
    expect(header.badge).toEqual({ variant: 'ok', label: 'Running' })
    expect(header.kpis.length).toBeGreaterThan(0)
    expect(header.kpis.length).toBeLessThanOrEqual(4)
    expect(header.kpis.map((k) => k.label)).toContain('Phase')
  })

  it('returns no badge for types without a meaningful status', () => {
    const header = overviewHeader('configmaps', { metadata: { name: 'cm' } })
    expect(header.badge).toBeNull()
    expect(header.kpis).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'

import { type Column, columnsFor, compareSort } from './columns'
import type { K8sObject } from './k8s/types'

function colOf(cols: Column[], id: string): Column {
  const c = cols.find((x) => x.id === id)
  if (!c) throw new Error(`missing column ${id}`)
  return c
}

const item = (
  name: string,
  ns = 'default',
  ts?: string,
  extra: Partial<K8sObject> = {},
): K8sObject => ({
  metadata: { name, namespace: ns, creationTimestamp: ts },
  ...extra,
})

describe('columnsFor', () => {
  it('always includes Name and Age', () => {
    for (const type of [
      'pods',
      'services',
      'nodes',
      'deployments',
      'customresourcedefinitions',
    ] as const) {
      const ids = columnsFor(type).map((c) => c.id)
      expect(ids).toContain('name')
      expect(ids).toContain('age')
    }
  })

  it('marks IP and Ports as optional for pods', () => {
    const cols = columnsFor('pods')
    const ip = cols.find((c) => c.id === 'ip')
    const ports = cols.find((c) => c.id === 'ports')
    expect(ip?.optional).toBe(true)
    expect(ports?.optional).toBe(true)
    expect(cols.find((c) => c.id === 'status')?.optional).toBeFalsy()
  })

  it('exposes optional External IP for services and IPs for nodes', () => {
    expect(columnsFor('services').find((c) => c.id === 'externalIP')?.optional).toBe(true)
    expect(columnsFor('nodes').find((c) => c.id === 'internalIP')?.optional).toBe(true)
    expect(columnsFor('nodes').find((c) => c.id === 'externalIP')?.optional).toBe(true)
  })

  it('formats service ports as port/protocol:targetPort', () => {
    const ports = columnsFor('services').find((c) => c.id === 'ports')
    const svc = item('web', 'default', undefined, {
      spec: { ports: [{ port: 80, targetPort: 8080, protocol: 'TCP' }] },
    })
    expect(ports?.cell(svc)).toBe('80/TCP:8080')
  })

  it('reads pod IP from status', () => {
    const ip = columnsFor('pods').find((c) => c.id === 'ip')
    expect(ip?.cell(item('p', 'default', undefined, { status: { podIP: '10.0.0.1' } }))).toBe(
      '10.0.0.1',
    )
    expect(ip?.cell(item('p'))).toBe('-')
  })

  it('adds Objects and Pods columns only for namespaces', () => {
    const nsCols = columnsFor('namespaces').map((c) => c.id)
    expect(nsCols).toEqual(['name', 'objects', 'pods', 'status', 'age'])
    for (const type of ['pods', 'services', 'nodes', 'deployments'] as const) {
      const ids = columnsFor(type).map((c) => c.id)
      expect(ids).not.toContain('objects')
      expect(ids).not.toContain('pods')
    }
  })

  it('shows - for namespace counts while stats are loading, numbers once loaded', () => {
    const loading = colOf(columnsFor('namespaces'), 'objects')
    expect(loading.cell(item('default', ''))).toBe('-')
    expect(loading.sort(item('default', ''))).toBe(-1)

    const stats = { default: { objects: 5, pods: 2 }, empty: { objects: 0, pods: 0 } }
    const cols = columnsFor('namespaces', stats)
    const objects = colOf(cols, 'objects')
    const pods = colOf(cols, 'pods')
    expect(objects.sort(item('default', ''))).toBe(5)
    expect(objects.sort(item('empty', ''))).toBe(0)
    expect(pods.sort(item('default', ''))).toBe(2)
    // A namespace missing from the loaded map has no objects: zero, not '-'.
    expect(objects.sort(item('gone', ''))).toBe(0)
    expect(pods.sort(item('gone', ''))).toBe(0)
  })
})

describe('compareSort', () => {
  it('compares numbers numerically', () => {
    expect(compareSort(2, 10)).toBeLessThan(0)
    expect(compareSort(10, 2)).toBeGreaterThan(0)
  })
  it('compares strings lexicographically', () => {
    expect(compareSort('a', 'b')).toBeLessThan(0)
  })
})

describe('sorting by column', () => {
  it('sorts pods by age ascending (oldest first)', () => {
    const age = colOf(columnsFor('pods'), 'age')
    const a = item('new', 'd', '2026-01-02T00:00:00Z')
    const b = item('old', 'd', '2026-01-01T00:00:00Z')
    const sorted = [a, b].sort((x, y) => compareSort(age.sort(x), age.sort(y)))
    expect(sorted[0].metadata?.name).toBe('old')
  })

  it('sorts by name alphabetically', () => {
    const name = colOf(columnsFor('pods'), 'name')
    const rows = [item('zeta'), item('alpha'), item('mid')]
    const sorted = [...rows].sort((x, y) => compareSort(name.sort(x), name.sort(y)))
    expect(sorted.map((r) => r.metadata?.name)).toEqual(['alpha', 'mid', 'zeta'])
  })
})

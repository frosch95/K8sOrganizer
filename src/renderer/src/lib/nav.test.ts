import { describe, expect, it } from 'vitest'

import type { CrdEntry } from '../lib/crds'

import { buildNavEntries, collapseKeyFor, isCollapsed, type NavEntry, type NavGroup } from './nav'

const groups: NavGroup[] = [
  {
    label: 'Workloads',
    types: [
      { type: 'pods', label: 'Pods' },
      { type: 'deployments', label: 'Deployments' },
    ],
  },
  { label: 'Network', types: [{ type: 'services', label: 'Services' }] },
]

const crd = (group: string, version: string, kind: string, plural: string): CrdEntry => ({
  key: `cr:${group}/${version}/${plural}`,
  group,
  version,
  plural,
  kind,
  scope: 'Namespaced',
})

const crByApiVersion: [string, CrdEntry[]][] = [
  [
    'example.com/v1',
    [crd('example.com', 'v1', 'Widget', 'widgets'), crd('example.com', 'v1', 'Gadget', 'gadgets')],
  ],
  ['other.io/v2', [crd('other.io', 'v2', 'Thing', 'things')]],
]

describe('buildNavEntries', () => {
  it('lists groups and helm before CR subgroups, with CR subgroups collapsed', () => {
    const entries = buildNavEntries(groups, {}, crByApiVersion)
    expect(entries.map((e) => e.kind)).toEqual([
      'group',
      'type',
      'type',
      'group',
      'type',
      'helmGroup',
      'helm',
      'crGroup',
      'crGroup',
      'analysis',
    ])
  })

  it('shows CR children when a subgroup is explicitly expanded', () => {
    const entries = buildNavEntries(groups, { 'cr:example.com/v1': false }, crByApiVersion)
    expect(entries.filter((e) => e.kind === 'cr').map((e) => e.key)).toEqual([
      'cr:example.com/v1/widgets',
      'cr:example.com/v1/gadgets',
    ])
  })

  it('hides the children of a collapsed resource group but keeps its header', () => {
    const entries = buildNavEntries(groups, { Workloads: true }, [])
    expect(entries.map((e) => e.kind)).toEqual([
      'group',
      'group',
      'type',
      'helmGroup',
      'helm',
      'analysis',
    ])
    expect(entries[0]).toMatchObject({ kind: 'group', label: 'Workloads' })
  })

  it('hides CR children of a collapsed apiVersion subgroup but keeps the subgroup header', () => {
    const entries = buildNavEntries(
      groups,
      { 'cr:example.com/v1': true, 'cr:other.io/v2': false },
      crByApiVersion,
    )
    expect(entries.filter((e) => e.kind === 'cr').map((e) => e.key)).toEqual([
      'cr:other.io/v2/things',
    ])
  })

  it('hides the helm child when the helm group is collapsed', () => {
    const entries = buildNavEntries(groups, { helm: true }, [])
    expect(entries.map((e) => e.kind)).not.toContain('helm')
    expect(entries.map((e) => e.kind)).toContain('helmGroup')
  })

  it('always lists the analysis entry (its maintenance header is not collapsible)', () => {
    const entries = buildNavEntries(groups, { maintenance: true }, [])
    expect(entries.map((e) => e.kind)).toContain('analysis')
    expect(entries.map((e) => e.kind)).not.toContain('maintenanceGroup')
  })
})

describe('collapseKeyFor', () => {
  it('maps each foldable kind to its collapsed-map key', () => {
    expect(collapseKeyFor({ kind: 'group', key: 'group:Workloads', label: 'Workloads' })).toBe(
      'Workloads',
    )
    expect(
      collapseKeyFor({ kind: 'crGroup', key: 'crGroup:example.com/v1', label: 'example.com/v1' }),
    ).toBe('cr:example.com/v1')
    expect(collapseKeyFor({ kind: 'helmGroup', key: 'helmGroup:helm', label: 'Helm' })).toBe('helm')
  })

  it('isCollapsed defaults CR keys to collapsed and everything else to expanded', () => {
    expect(isCollapsed({}, 'cr:example.com/v1')).toBe(true)
    expect(isCollapsed({}, 'Workloads')).toBe(false)
    expect(isCollapsed({}, 'helm')).toBe(false)
    expect(isCollapsed({ 'cr:example.com/v1': false }, 'cr:example.com/v1')).toBe(false)
    expect(isCollapsed({ Workloads: true }, 'Workloads')).toBe(true)
  })

  it('returns null for leaf entries', () => {
    const leaf: NavEntry = { kind: 'helm', key: 'helm' }
    expect(collapseKeyFor(leaf)).toBeNull()
    expect(collapseKeyFor({ kind: 'analysis', key: 'analysis' })).toBeNull()
    expect(collapseKeyFor({ kind: 'type', key: 'type:pods', type: 'pods' })).toBeNull()
    expect(
      collapseKeyFor({
        kind: 'cr',
        key: 'cr:x',
        crd: crd('example.com', 'v1', 'Widget', 'widgets'),
      }),
    ).toBeNull()
  })
})

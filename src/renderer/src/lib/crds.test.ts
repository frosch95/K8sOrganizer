import { describe, expect, it } from 'vitest'
import { crdEntriesOf } from './crds'

describe('crdEntriesOf', () => {
  it('maps a CRD to its navigation entry', () => {
    expect(
      crdEntriesOf([
        {
          spec: {
            group: 'example.com',
            names: { kind: 'Widget', plural: 'widgets' },
            scope: 'Namespaced',
            versions: [{ name: 'v1', storage: true, served: true }],
          },
        },
      ]),
    ).toEqual([
      {
        key: 'cr:example.com/v1/widgets',
        group: 'example.com',
        version: 'v1',
        plural: 'widgets',
        kind: 'Widget',
        scope: 'Namespaced',
      },
    ])
  })

  it('prefers the storage version, then the first version, then v1', () => {
    const crd = (versions?: { name: string; storage?: boolean }[]) => ({
      spec: { group: 'g.io', names: { kind: 'K', plural: 'ks' }, versions },
    })
    expect(
      crdEntriesOf([
        crd([
          { name: 'v1', storage: false },
          { name: 'v1beta1', storage: true },
        ]),
      ])[0].version,
    ).toBe('v1beta1')
    expect(crdEntriesOf([crd([{ name: 'v2' }, { name: 'v1' }])])[0].version).toBe('v2')
    expect(crdEntriesOf([crd([])])[0].version).toBe('v1')
  })

  it('falls back to the plural for the kind and Namespaced for the scope', () => {
    expect(crdEntriesOf([{ spec: { group: 'g.io', names: { plural: 'ks' } } }])[0]).toMatchObject({
      kind: 'ks',
      scope: 'Namespaced',
    })
  })

  it('tolerates a CRD without a spec', () => {
    expect(crdEntriesOf([{}])[0]).toMatchObject({
      group: '',
      plural: '',
      kind: '',
      scope: 'Namespaced',
    })
  })
})

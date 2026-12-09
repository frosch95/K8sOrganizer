import { describe, expect, it } from 'vitest'

import { ANALYSIS_PLUGINS } from './plugins'

describe('ANALYSIS_PLUGINS', () => {
  it('covers every AnalysisPluginId exactly once', () => {
    const ids = ANALYSIS_PLUGINS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    // Update this count when adding or removing a plugin — it guards against
    // a rule and its AnalysisPluginId drifting apart.
    expect(ids.length).toBe(36)
  })

  it('assigns a severity within 1..5 to every plugin', () => {
    for (const plugin of ANALYSIS_PLUGINS) {
      expect(plugin.severity).toBeGreaterThanOrEqual(1)
      expect(plugin.severity).toBeLessThanOrEqual(5)
    }
  })

  it('declares no unknown inputs', () => {
    const known = new Set([
      'pods',
      'services',
      'ingresses',
      'configmaps',
      'secrets',
      'deployments',
      'statefulsets',
      'daemonsets',
      'replicasets',
      'serviceaccounts',
      'persistentvolumeclaims',
      'persistentvolumes',
      'nodes',
      'poddisruptionbudgets',
      'jobs',
      'roles',
      'clusterroles',
      'cronjobs',
      'networkpolicies',
      'rolebindings',
      'clusterrolebindings',
      'horizontalpodautoscalers',
      'resourcequotas',
      'tlsSecrets',
      'events',
    ])
    for (const plugin of ANALYSIS_PLUGINS) {
      for (const input of plugin.inputs) {
        expect(known.has(input)).toBe(true)
      }
    }
  })
})

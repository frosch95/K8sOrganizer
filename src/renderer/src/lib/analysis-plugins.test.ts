import { describe, expect, it } from 'vitest'

import { ANALYSIS_DISPLAY_PLUGINS, displayPluginFor } from './analysis-plugins'

describe('ANALYSIS_DISPLAY_PLUGINS', () => {
  it('has a documentation link for every plugin', () => {
    expect(ANALYSIS_DISPLAY_PLUGINS.length).toBeGreaterThan(0)
    for (const plugin of ANALYSIS_DISPLAY_PLUGINS) {
      expect(plugin.docsUrl, `docsUrl missing for ${plugin.id}`).toMatch(/^https:\/\//)
    }
  })

  it('resolves every plugin by id', () => {
    for (const plugin of ANALYSIS_DISPLAY_PLUGINS) {
      expect(displayPluginFor(plugin.id)?.id).toBe(plugin.id)
    }
    expect(displayPluginFor('does-not-exist')).toBeUndefined()
  })
})

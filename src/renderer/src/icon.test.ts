import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('renderer icon paths', () => {
  it('uses file-relative icon URLs for packaged file:// builds', () => {
    const indexHtml = readFileSync(resolve('src/renderer/index.html'), 'utf8')
    const sidebar = readFileSync(resolve('src/renderer/src/components/Sidebar.tsx'), 'utf8')

    expect(indexHtml).toContain('href="./icon.png"')
    expect(sidebar).toContain('src="./icon.png"')
    expect(indexHtml).not.toContain('href="/icon.png"')
    expect(sidebar).not.toContain('src="/icon.png"')
  })
})

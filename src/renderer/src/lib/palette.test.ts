import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8')

function parseVars(selector: string): Record<string, string> {
  const escaped = selector.replace('.', '\\.')
  const block = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1]
  if (!block) throw new Error(`selector ${selector} not found in style.css`)
  const vars: Record<string, string> = {}
  for (const m of block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[m[1]] = m[2]
  return vars
}

const themes = { dark: parseVars(':root'), light: parseVars('.light') }

function luminance(hex: string): number {
  const c = hex.replace('#', '')
  const rgb = [0, 2, 4]
    .map((i) => Number.parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/** WCAG contrast ratio between two hex colors. */
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

/** Badge background: token color at 15% opacity over the panel. */
function badgeBg(color: string, panel: string): string {
  const f = [1, 3, 5].map((i) => Number.parseInt(color.replace('#', '').slice(i - 1, i + 1), 16))
  const b = [1, 3, 5].map((i) => Number.parseInt(panel.replace('#', '').slice(i - 1, i + 1), 16))
  return `#${f
    .map((v, i) =>
      Math.round(v * 0.15 + b[i] * 0.85)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const AA = 4.5

describe('palette tokens in style.css', () => {
  for (const [name, t] of Object.entries(themes)) {
    it(`${name}: primary and secondary text pass WCAG AA on the app background`, () => {
      expect(contrast(t['--ink'], t['--bg-app'])).toBeGreaterThanOrEqual(AA)
      expect(contrast(t['--ink-2'], t['--bg-app'])).toBeGreaterThanOrEqual(AA)
    })

    it(`${name}: accent passes WCAG AA on app and active backgrounds`, () => {
      expect(contrast(t['--accent'], t['--bg-app'])).toBeGreaterThanOrEqual(AA)
      expect(contrast(t['--accent'], t['--bg-active'])).toBeGreaterThanOrEqual(AA)
    })

    it(`${name}: info is a distinct hue from accent`, () => {
      expect(t['--info']).not.toBe(t['--accent'])
    })

    for (const token of ['--ok', '--warn', '--error', '--info']) {
      it(`${name}: ${token} passes WCAG AA on panel and on its badge background`, () => {
        expect(contrast(t[token], t['--bg-panel'])).toBeGreaterThanOrEqual(AA)
        expect(contrast(t[token], badgeBg(t[token], t['--bg-panel']))).toBeGreaterThanOrEqual(AA)
      })
    }
  }
})

describe('focus ring policy', () => {
  it('style.css defines a consistent :focus-visible outline using the accent', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--accent\)/)
  })
})

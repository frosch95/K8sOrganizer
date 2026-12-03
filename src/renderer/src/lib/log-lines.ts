// ANSI escape sequences (CSI and OSC) take no columns on screen.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching ESC is the point
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const TAB_WIDTH = 8

/** Display width of a single line (no newlines): ANSI stripped, tabs expanded. */
function displayWidth(line: string): number {
  let width = 0
  for (const ch of line.replace(ANSI, '')) {
    if (ch === '\t') width += TAB_WIDTH - (width % TAB_WIDTH)
    else if (ch !== '\r') width++
  }
  return width
}

/**
 * Tracks the widest line of a log arriving in chunks (lines can span
 * chunks). Used to size the terminal in no-wrap mode so long lines can be
 * scrolled to horizontally instead of being cut off.
 */
export class LineWidthTracker {
  private partial = ''
  private widest = 0

  /** Feeds a chunk; returns the widest line width seen so far. */
  push(chunk: string): number {
    const lines = (this.partial + chunk).split('\n')
    this.partial = lines.pop() ?? ''
    for (const line of lines) this.widest = Math.max(this.widest, displayWidth(line))
    this.widest = Math.max(this.widest, displayWidth(this.partial))
    return this.widest
  }

  get max(): number {
    return this.widest
  }

  reset(): void {
    this.partial = ''
    this.widest = 0
  }
}

/** The last `count` lines of `text` (the terminal keeps no more than that). */
export function tailLines(text: string, count: number): string {
  let idx = text.length
  // A trailing newline ends the last line rather than starting a new one.
  if (text.endsWith('\n')) idx--
  for (let i = 0; i < count; i++) {
    idx = text.lastIndexOf('\n', idx - 1)
    if (idx < 0) return text
  }
  return text.slice(idx + 1)
}

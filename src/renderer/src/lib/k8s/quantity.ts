const QUANTITY_RE = /^([+-]?\d+(?:\.\d+)?)(m|Ki|Mi|Gi|Ti|Pi|k|M|G|T|P)?$/
const SUFFIX_MULTIPLIER: Record<string, number> = {
  m: 1e-3,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
}

/** Parses a Kubernetes quantity ('100m', '128Mi', '2') into base units; null when unparsable. */
export function parseQuantity(q: string): number | null {
  const m = QUANTITY_RE.exec(q.trim())
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  return n * (SUFFIX_MULTIPLIER[m[2] ?? ''] ?? 1)
}

/** Formats base units back into a compact quantity string ('100m', '2', '128Mi'). */
export function formatQuantity(n: number): string {
  if (Number.isInteger(n)) return String(n)
  const milli = n * 1000
  if (Number.isInteger(milli)) return `${milli}m`
  return String(Math.round(n * 1e6) / 1e6)
}

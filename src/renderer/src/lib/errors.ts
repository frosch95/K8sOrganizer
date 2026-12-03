/**
 * Maps raw Kubernetes API errors to plain-language summaries.
 * k8s API errors arrive as JSON-ish strings like:
 *   `Error: ApiError: ... 403 Forbidden: User "x" cannot delete resource "pods" ...`
 * or as thrown Error.message from @kubernetes/client-node.
 */

export type ErrorCategory =
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'invalid'
  | 'unauthorized'
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'unknown'

export interface MappedError {
  category: ErrorCategory
  /** Plain-language i18n key for the summary. */
  summary: string
  /** Template variables for the summary (e.g. extracted reason). */
  vars?: Record<string, string>
  /** The original raw message, shown on expand. */
  raw: string
}

/** Extract a status code from a raw error string, if present. */
function extractStatusCode(raw: string): number | null {
  const m = raw.match(/\b([45]\d{2})\b/)
  return m ? Number.parseInt(m[1], 10) : null
}

/** Try to pull a human-readable reason out of a k8s ApiError message. */
function extractReason(raw: string): string | null {
  // Pattern: `... 403 Forbidden: User "admin" cannot delete resource "pods" in API group "" in the namespace "default"`
  const colonIdx = raw.indexOf(':')
  if (colonIdx === -1) return null
  const after = raw.slice(colonIdx + 1).trim()
  // Take up to the first sentence end or newline for a concise reason
  // (not every period: "apiextensions.k8s.io" belongs to the reason).
  const reason = after.split(/\.\s|\.$|\n/)[0]?.trim()
  return reason && reason.length > 0 && reason.length < 300 ? reason : null
}

/**
 * Drop the wrapping Electron adds to errors from the main process
 * ("Error invoking remote method 'k8s:list-resources': Error: ...").
 */
function stripIpcPrefix(raw: string): string {
  return raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^Error:\s*/, '')
}

/**
 * Map a raw error message to a structured, user-friendly error.
 * The summary is actionable; the raw message is preserved for debugging.
 */
export function mapError(rawMessage: string): MappedError {
  const raw = rawMessage.trim()
  const message = stripIpcPrefix(raw)
  const lower = message.toLowerCase()
  const code = extractStatusCode(message)

  // Network / connection errors
  if (
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('network') ||
    lower.includes('fetch failed') ||
    lower.includes('connection refused') ||
    lower.includes('unable to connect') ||
    lower.includes('eai_again')
  ) {
    return {
      category: 'network',
      summary: 'errors.network',
      raw,
    }
  }

  // Timeout
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('etimedout')) {
    return { category: 'timeout', summary: 'errors.timeout', raw }
  }

  // HTTP status codes
  if (code === 403 || lower.includes('forbidden')) {
    const reason = extractReason(message)
    return {
      category: 'forbidden',
      summary: 'errors.forbiddenReason',
      vars: reason ? { reason } : undefined,
      raw,
    }
  }
  if (code === 404 || lower.includes('not found') || lower.includes('notfound')) {
    return { category: 'notFound', summary: 'errors.notFound', raw }
  }
  if (code === 401 || lower.includes('unauthorized')) {
    return { category: 'unauthorized', summary: 'errors.unauthorized', raw }
  }
  if (code === 409 || lower.includes('conflict') || lower.includes('already exists')) {
    return { category: 'conflict', summary: 'errors.conflict', raw }
  }
  if (code === 422 || code === 400 || lower.includes('invalid') || lower.includes('bad request')) {
    const reason = extractReason(message)
    return { category: 'invalid', summary: 'errors.invalid', raw }
  }
  if (
    code === 503 ||
    code === 502 ||
    lower.includes('unavailable') ||
    lower.includes('service unavailable')
  ) {
    return { category: 'unavailable', summary: 'errors.unavailable', raw }
  }
  if (code !== null && code >= 500) {
    return { category: 'unavailable', summary: 'errors.serverError', raw }
  }

  return { category: 'unknown', summary: 'errors.unknown', raw }
}

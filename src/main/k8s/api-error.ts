/**
 * Errors from the Kubernetes API arrive from @kubernetes/client-node as
 * ApiException, whose message is a dump of status code, body and response
 * headers ("HTTP-Code: 403\nMessage: Unknown API Status Code!\nBody: ...").
 * These helpers turn that into a short, readable error.
 */

/** HTTP status of a failed API call, or null for other errors. */
export function apiStatusCode(err: unknown): number | null {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'number' && code >= 400 && code < 600 ? code : null
}

/** True when the API refused the call for lack of permission (401 or 403). */
export function isAccessDenied(err: unknown): boolean {
  const code = apiStatusCode(err)
  return code === 401 || code === 403
}

interface ApiStatus {
  reason?: string
  message?: string
}

function statusOf(body: unknown): ApiStatus | null {
  let value: unknown = body
  if (typeof body === 'string') {
    try {
      value = JSON.parse(body)
    } catch {
      return body.trim() ? { message: body.trim() } : null
    }
  }
  if (!value || typeof value !== 'object') return null
  const { reason, message } = value as Record<string, unknown>
  return {
    reason: typeof reason === 'string' ? reason : undefined,
    message: typeof message === 'string' ? message : undefined,
  }
}

/**
 * Readable form of an API error: "403 Forbidden: pods is forbidden: User ...".
 * Errors that are not API errors are returned unchanged.
 */
export function toReadableError(err: unknown): unknown {
  const code = apiStatusCode(err)
  if (code === null) return err
  const status = statusOf((err as { body?: unknown }).body)
  const reason = status?.reason ?? 'Error'
  const message = status?.message ? `: ${status.message}` : ''
  const readable = new Error(`${code} ${reason}${message}`)
  ;(readable as Error & { code: number }).code = code
  return readable
}

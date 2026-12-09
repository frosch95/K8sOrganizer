import https from 'node:https'

import type { KubeConfig } from '@kubernetes/client-node'

/** Error thrown for a non-2xx response; carries the status code and body. */
export interface K8sHttpError extends Error {
  code: number
  body: string
}

export interface K8sRequestOptions {
  method: string
  path: string
  contentType?: string
  body?: string
  accept?: string
  searchParams?: Record<string, string>
  /** When false, non-2xx responses resolve instead of rejecting (existence checks). */
  throwOnError?: boolean
}

export interface K8sResponse {
  status: number
  body: string
}

/**
 * One HTTPS request against the API server. Collects the response body and,
 * unless `throwOnError` is false, rejects with a `K8sHttpError` carrying the
 * status code and body — the shape `api-error.ts` turns into a short,
 * readable message.
 */
export function k8sRequest(kc: KubeConfig, opts: K8sRequestOptions): Promise<K8sResponse> {
  const cluster = kc.getCurrentCluster()
  if (!cluster) throw new Error('Not connected to a cluster')

  const url = new URL(opts.path, cluster.server)
  for (const [key, value] of Object.entries(opts.searchParams ?? {})) {
    url.searchParams.set(key, value)
  }
  const headers: Record<string, string> = {}
  if (opts.contentType) headers['Content-Type'] = opts.contentType
  if (opts.accept) headers.Accept = opts.accept
  const options: https.RequestOptions = { method: opts.method, headers }
  kc.applyToHTTPSOptions(options)

  return new Promise((resolve, reject) => {
    const req = https.request(url, options, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => {
        const status = res.statusCode ?? 0
        const body = Buffer.concat(chunks).toString('utf8')
        if (opts.throwOnError !== false && status >= 400) {
          const err = new Error(`${opts.method} ${opts.path} failed (${status})`) as K8sHttpError
          err.code = status
          err.body = body
          reject(err)
        } else {
          resolve({ status, body })
        }
      })
    })
    req.on('error', reject)
    if (opts.body !== undefined) req.write(opts.body)
    req.end()
  })
}

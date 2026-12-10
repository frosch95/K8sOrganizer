import https from 'node:https'
import type { KubeConfig } from '@kubernetes/client-node'
import { KubeConfig as RealKubeConfig } from '@kubernetes/client-node'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { k8sRequest } from './http-client'

/** A kubeconfig with a token user against an https cluster. */
function kubeConfig(): KubeConfig {
  const kc = new RealKubeConfig()
  kc.loadFromOptions({
    clusters: [{ name: 'c', server: 'https://127.0.0.1:6443', skipTLSVerify: true }],
    users: [{ name: 'u', token: 'secret-token' }],
    contexts: [{ name: 'ctx', cluster: 'c', user: 'u' }],
    currentContext: 'ctx',
  })
  return kc
}

interface Sink {
  data: (chunk: string | Buffer) => void
  end: () => void
  error: (err: Error) => void
}

/** Spies on https.request; the returned controller drives the fake response. */
function requestMock(statusCode = 200) {
  let sink: Sink | undefined
  const reqHandlers: Record<string, (err?: unknown) => void> = {}
  const req = {
    write: vi.fn(),
    end: vi.fn(),
    on: vi.fn((event: string, listener: (err?: unknown) => void) => {
      reqHandlers[event] = listener
      return req
    }),
  }
  const request = vi.spyOn(https, 'request').mockImplementation(((
    _url: unknown,
    _opts: unknown,
    callback: (res: unknown) => void,
  ) => {
    const listeners: Record<string, (value?: unknown) => void> = {}
    const res = {
      statusCode,
      on: (event: string, listener: (value?: unknown) => void) => {
        listeners[event] = listener
        return res
      },
    }
    sink = {
      data: (chunk) => listeners.data?.(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
      end: () => listeners.end?.(),
      error: (err) => listeners.error?.(err),
    }
    callback(res)
    return req as never
  }) as never)
  return {
    req,
    request,
    respond: () => sink,
    reqError: (err: Error) => reqHandlers.error?.(err),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('k8sRequest', () => {
  it('throws when no cluster is configured', () => {
    expect(() => k8sRequest(new RealKubeConfig(), { method: 'GET', path: '/api/v1' })).toThrow(
      'Not connected to a cluster',
    )
  })

  it('builds the URL, applies auth and concatenates the body chunks', async () => {
    const kc = kubeConfig()
    const { req, request, respond } = requestMock()

    const pending = k8sRequest(kc, {
      method: 'GET',
      path: '/api/v1/namespaces/shop/pods',
      searchParams: { limit: '500', continue: 'abc' },
      accept: 'application/json',
    })

    const [url, options] = request.mock.calls[0]
    expect(String(url)).toBe(
      'https://127.0.0.1:6443/api/v1/namespaces/shop/pods?limit=500&continue=abc',
    )
    expect(options).toMatchObject({
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: 'Bearer secret-token' },
    })

    respond()?.data('{"ok":')
    respond()?.data('true}')
    respond()?.end()
    await expect(pending).resolves.toEqual({ status: 200, body: '{"ok":true}' })
    expect(req.write).not.toHaveBeenCalled()
  })

  it('writes the body and sets the content type for POST', async () => {
    const kc = kubeConfig()
    const { req, request, respond } = requestMock()

    const pending = k8sRequest(kc, {
      method: 'POST',
      path: '/api/v1/pods',
      contentType: 'application/json',
      body: '{"metadata":{"name":"web"}}',
    })

    expect(request.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    expect(req.write).toHaveBeenCalledWith('{"metadata":{"name":"web"}}')
    respond()?.end()
    await pending
  })

  it('resolves with the status for an error when throwOnError is false', async () => {
    const kc = kubeConfig()
    const { respond } = requestMock(404)

    const pending = k8sRequest(kc, {
      method: 'GET',
      path: '/api/v1/namespaces/shop/pods/web',
      throwOnError: false,
    })
    respond()?.data('{"reason":"NotFound"}')
    respond()?.end()

    await expect(pending).resolves.toEqual({ status: 404, body: '{"reason":"NotFound"}' })
  })

  it('rejects with a K8sHttpError carrying code and body for an error status', async () => {
    const kc = kubeConfig()
    const { respond } = requestMock(403)

    const pending = k8sRequest(kc, { method: 'GET', path: '/api/v1/secrets' })
    respond()?.data('{"message":"forbidden"}')
    respond()?.end()

    await expect(pending).rejects.toMatchObject({
      message: 'GET /api/v1/secrets failed (403)',
      code: 403,
      body: '{"message":"forbidden"}',
    })
  })

  it('rejects when the request itself errors', async () => {
    const kc = kubeConfig()
    const { reqError } = requestMock()

    const pending = k8sRequest(kc, { method: 'GET', path: '/api/v1' })
    reqError(new Error('ECONNREFUSED'))

    await expect(pending).rejects.toThrow('ECONNREFUSED')
  })
})

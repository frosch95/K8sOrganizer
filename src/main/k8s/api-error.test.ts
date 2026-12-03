import { ApiException } from '@kubernetes/client-node'
import { describe, expect, it } from 'vitest'

import { apiStatusCode, isAccessDenied, toReadableError } from './api-error'

const forbidden = () =>
  new ApiException(
    403,
    'Unknown API Status Code!',
    JSON.stringify({
      kind: 'Status',
      status: 'Failure',
      message:
        'customresourcedefinitions.apiextensions.k8s.io is forbidden: User "dev" cannot list resource "customresourcedefinitions" in API group "apiextensions.k8s.io" at the cluster scope',
      reason: 'Forbidden',
      code: 403,
    }),
    { 'audit-id': 'abc' },
  )

describe('API errors', () => {
  it('turns an ApiException into a short message without body dump and headers', () => {
    const err = toReadableError(forbidden()) as Error & { code: number }
    expect(err.message).toBe(
      '403 Forbidden: customresourcedefinitions.apiextensions.k8s.io is forbidden: User "dev" cannot list resource "customresourcedefinitions" in API group "apiextensions.k8s.io" at the cluster scope',
    )
    expect(err.code).toBe(403)
    expect(err.message).not.toContain('audit-id')
  })

  it('handles an already parsed or non-JSON body', () => {
    const parsed = new ApiException(
      404,
      'x',
      { reason: 'NotFound', message: 'pods "a" not found' },
      {},
    )
    expect((toReadableError(parsed) as Error).message).toBe('404 NotFound: pods "a" not found')
    const text = new ApiException(500, 'x', 'boom', {})
    expect((toReadableError(text) as Error).message).toBe('500 Error: boom')
  })

  it('leaves other errors alone', () => {
    const err = new Error('connect ECONNREFUSED')
    expect(toReadableError(err)).toBe(err)
    expect(apiStatusCode(err)).toBeNull()
  })

  it('recognizes missing permission', () => {
    expect(isAccessDenied(forbidden())).toBe(true)
    expect(isAccessDenied(new ApiException(401, 'x', '', {}))).toBe(true)
    expect(isAccessDenied(new ApiException(404, 'x', '', {}))).toBe(false)
    expect(isAccessDenied(new Error('403'))).toBe(false)
  })
})

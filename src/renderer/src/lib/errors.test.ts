import { describe, expect, it } from 'vitest'

import { mapError } from './errors'

describe('mapError', () => {
  it('maps 403 forbidden with reason', () => {
    const raw =
      'Error: ApiError: 403 Forbidden: User "dev" cannot delete resource "pods" in API group "" in the namespace "default"'
    const result = mapError(raw)
    expect(result.category).toBe('forbidden')
    expect(result.raw).toBe(raw)
  })

  it('maps 404 not found', () => {
    const result = mapError('Error: 404 Not Found')
    expect(result.category).toBe('notFound')
  })

  it('maps connection refused to network', () => {
    const result = mapError('Error: connect ECONNREFUSED 127.0.0.1:6443')
    expect(result.category).toBe('network')
  })

  it('maps timeout', () => {
    const result = mapError('Error: Request timed out after 30000ms')
    expect(result.category).toBe('timeout')
  })

  it('maps 409 conflict', () => {
    const result = mapError('Error: 409 Conflict: the object has been modified')
    expect(result.category).toBe('conflict')
  })

  it('maps 401 unauthorized', () => {
    const result = mapError('Error: 401 Unauthorized')
    expect(result.category).toBe('unauthorized')
  })

  it('maps 422 invalid', () => {
    const result = mapError('Error: 422 Invalid: spec.replicas is required')
    expect(result.category).toBe('invalid')
  })

  it('maps 503 unavailable', () => {
    const result = mapError('Error: 503 Service Unavailable')
    expect(result.category).toBe('unavailable')
  })

  it('maps 500 server error', () => {
    const result = mapError('Error: 500 Internal Server Error')
    expect(result.category).toBe('unavailable')
  })

  it('falls back to unknown for unrecognized errors', () => {
    const result = mapError('some weird error')
    expect(result.category).toBe('unknown')
    expect(result.raw).toBe('some weird error')
  })

  it('extracts the reason from an error passed on by the main process', () => {
    const raw =
      'Error invoking remote method \'k8s:list-resources\': Error: 403 Forbidden: customresourcedefinitions.apiextensions.k8s.io is forbidden: User "dev" cannot list resource "customresourcedefinitions" at the cluster scope: User does not have access to the resource in Azure. Update role assignment to allow access.'
    const result = mapError(raw)
    expect(result.category).toBe('forbidden')
    expect(result.vars?.reason).toBe(
      'customresourcedefinitions.apiextensions.k8s.io is forbidden: User "dev" cannot list resource "customresourcedefinitions" at the cluster scope: User does not have access to the resource in Azure',
    )
    expect(result.raw).toBe(raw)
  })

  it('preserves the raw message in all cases', () => {
    const raw = 'Error: 403 Forbidden: custom message'
    expect(mapError(raw).raw).toBe(raw)
  })
})

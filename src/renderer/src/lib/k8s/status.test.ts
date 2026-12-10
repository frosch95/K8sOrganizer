import { describe, expect, it } from 'vitest'
import { statusBadge } from './status'

const pod = (phase?: string) => (phase ? { status: { phase } } : {})

const workload = (readyReplicas: number, replicas: number) => ({
  status: { readyReplicas, replicas },
})

const daemonset = (numberReady: number, desiredNumberScheduled: number) => ({
  status: { numberReady, desiredNumberScheduled },
})

const job = (conditions: { type: string; status: string }[], active = 0) => ({
  status: { conditions, active },
})

const withConditions = (conditions: { type: string; status: string }[]) => ({
  status: { conditions },
})

describe('statusBadge', () => {
  describe('pods', () => {
    it('maps the pod phase to a badge', () => {
      expect(statusBadge('pods', pod('Running'))).toEqual({ variant: 'ok', label: 'Running' })
      expect(statusBadge('pods', pod('Pending'))).toEqual({ variant: 'warn', label: 'Pending' })
      expect(statusBadge('pods', pod('Failed'))).toEqual({ variant: 'error', label: 'Failed' })
      expect(statusBadge('pods', pod('Succeeded'))).toEqual({ variant: 'info', label: 'Succeeded' })
      expect(statusBadge('pods', pod())).toEqual({ variant: 'info', label: 'Unknown' })
    })
  })

  describe('replica workloads', () => {
    it('reports Ready when every replica is ready', () => {
      for (const type of ['deployments', 'replicasets', 'statefulsets', 'replicationcontrollers']) {
        expect(statusBadge(type, workload(2, 2))).toEqual({ variant: 'ok', label: 'Ready' })
      }
    })

    it('reports Unavailable when nothing is ready', () => {
      expect(statusBadge('deployments', workload(0, 3))).toEqual({
        variant: 'warn',
        label: 'Unavailable',
      })
      expect(statusBadge('deployments', workload(0, 0))).toEqual({
        variant: 'warn',
        label: 'Unavailable',
      })
    })

    it('reports Progressing when some but not all replicas are ready', () => {
      expect(statusBadge('statefulsets', workload(1, 3))).toEqual({
        variant: 'warn',
        label: 'Progressing',
      })
    })
  })

  describe('daemonsets', () => {
    it('reports Ready only when every scheduled pod is ready', () => {
      expect(statusBadge('daemonsets', daemonset(3, 3))).toEqual({ variant: 'ok', label: 'Ready' })
      expect(statusBadge('daemonsets', daemonset(2, 3))).toEqual({
        variant: 'warn',
        label: 'Progressing',
      })
      expect(statusBadge('daemonsets', daemonset(0, 3))).toEqual({
        variant: 'warn',
        label: 'Unavailable',
      })
    })
  })

  describe('jobs', () => {
    it('reports Complete, Failed, Active and Pending', () => {
      expect(statusBadge('jobs', job([{ type: 'Complete', status: 'True' }]))).toEqual({
        variant: 'ok',
        label: 'Complete',
      })
      expect(statusBadge('jobs', job([{ type: 'Failed', status: 'True' }]))).toEqual({
        variant: 'error',
        label: 'Failed',
      })
      expect(statusBadge('jobs', job([], 1))).toEqual({ variant: 'info', label: 'Active' })
      expect(statusBadge('jobs', job([]))).toEqual({ variant: 'warn', label: 'Pending' })
    })
  })

  it('reports services as Active', () => {
    expect(statusBadge('services', {})).toEqual({ variant: 'ok', label: 'Active' })
  })

  describe('persistentvolumeclaims', () => {
    it('maps the phase to a badge', () => {
      expect(statusBadge('persistentvolumeclaims', { status: { phase: 'Bound' } })).toEqual({
        variant: 'ok',
        label: 'Bound',
      })
      expect(statusBadge('persistentvolumeclaims', { status: { phase: 'Pending' } })).toEqual({
        variant: 'warn',
        label: 'Pending',
      })
      expect(statusBadge('persistentvolumeclaims', { status: { phase: 'Lost' } })).toEqual({
        variant: 'info',
        label: 'Lost',
      })
    })
  })

  describe('nodes', () => {
    it('reports Ready only for a True Ready condition', () => {
      expect(statusBadge('nodes', withConditions([{ type: 'Ready', status: 'True' }]))).toEqual({
        variant: 'ok',
        label: 'Ready',
      })
      expect(statusBadge('nodes', withConditions([{ type: 'Ready', status: 'False' }]))).toEqual({
        variant: 'error',
        label: 'NotReady',
      })
    })
  })

  describe('persistentvolumes', () => {
    it('maps the phase to a badge', () => {
      expect(statusBadge('persistentvolumes', { status: { phase: 'Bound' } })).toEqual({
        variant: 'ok',
        label: 'Bound',
      })
      expect(statusBadge('persistentvolumes', { status: { phase: 'Available' } })).toEqual({
        variant: 'info',
        label: 'Available',
      })
      expect(statusBadge('persistentvolumes', { status: { phase: 'Failed' } })).toEqual({
        variant: 'error',
        label: 'Failed',
      })
      expect(statusBadge('persistentvolumes', { status: { phase: 'Released' } })).toEqual({
        variant: 'warn',
        label: 'Released',
      })
    })
  })

  describe('certificatesigningrequests', () => {
    it('maps the condition to a badge', () => {
      expect(
        statusBadge(
          'certificatesigningrequests',
          withConditions([{ type: 'Approved', status: 'True' }]),
        ),
      ).toEqual({
        variant: 'ok',
        label: 'Approved',
      })
      expect(
        statusBadge(
          'certificatesigningrequests',
          withConditions([{ type: 'Denied', status: 'True' }]),
        ),
      ).toEqual({
        variant: 'error',
        label: 'Denied',
      })
      expect(statusBadge('certificatesigningrequests', withConditions([]))).toEqual({
        variant: 'warn',
        label: 'Pending',
      })
    })
  })

  describe('namespaces', () => {
    it('reports Active vs a warn variant for other phases', () => {
      expect(statusBadge('namespaces', { status: { phase: 'Active' } })).toEqual({
        variant: 'ok',
        label: 'Active',
      })
      expect(statusBadge('namespaces', { status: { phase: 'Terminating' } })).toEqual({
        variant: 'warn',
        label: 'Terminating',
      })
    })
  })

  it('falls back to a neutral badge for unknown resource types', () => {
    expect(statusBadge('somethingelse', {})).toEqual({ variant: 'neutral', label: '—' })
  })
})

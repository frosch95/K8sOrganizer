import { describe, expect, it } from 'vitest'

import { base64Encode } from './secret'

import {
  configMapValue,
  envRefs,
  envVarRef,
  podEnvContainers,
  resolveFieldRef,
  resolveResourceFieldRef,
  secretValue,
} from './pod-env'

const pod = {
  spec: {
    initContainers: [
      {
        name: 'init',
        env: [{ name: 'INIT_MODE', value: 'setup' }],
      },
    ],
    containers: [
      {
        name: 'app',
        env: [
          { name: 'PLAIN', value: 'hello' },
          { name: 'FROM_CM', valueFrom: { configMapKeyRef: { name: 'settings', key: 'mode' } } },
          {
            name: 'FROM_SECRET',
            valueFrom: { secretKeyRef: { name: 'creds', key: 'password', optional: true } },
          },
          { name: 'NODE_NAME', valueFrom: { fieldRef: { fieldPath: 'spec.nodeName' } } },
          {
            name: 'CPU_LIMIT',
            valueFrom: { resourceFieldRef: { resource: 'limits.cpu' } },
          },
          { value: 'entry without a name' },
        ],
        envFrom: [
          { configMapRef: { name: 'shared-env' } },
          { prefix: 'SEC_', secretRef: { name: 'creds' } },
        ],
      },
      { name: 'sidecar', env: [] },
    ],
  },
}

describe('podEnvContainers', () => {
  it('collects env and envFrom per container, init containers included', () => {
    const containers = podEnvContainers(pod)
    expect(containers.map((c) => c.name)).toEqual(['app', 'init'])
    const app = containers[0]
    expect(app.isInit).toBe(false)
    expect(app.env.map((e) => e.name)).toEqual([
      'PLAIN',
      'FROM_CM',
      'FROM_SECRET',
      'NODE_NAME',
      'CPU_LIMIT',
    ])
    expect(app.envFrom).toHaveLength(2)
    const init = containers[1]
    expect(init.isInit).toBe(true)
    expect(init.env[0].value).toBe('setup')
  })

  it('drops containers without env and entries without a name', () => {
    const containers = podEnvContainers(pod)
    expect(containers.find((c) => c.name === 'sidecar')).toBeUndefined()
    const app = containers.find((c) => c.name === 'app')
    expect(app?.env).toHaveLength(5)
  })

  it('returns an empty list when the pod has no containers', () => {
    expect(podEnvContainers({})).toEqual([])
    expect(podEnvContainers({ spec: { containers: [{ name: 'x' }] } })).toEqual([])
  })
})

describe('envVarRef / envRefs', () => {
  it('returns the configmap or secret reference of an env var', () => {
    const containers = podEnvContainers(pod)
    const app = containers[0]
    expect(envVarRef(app.env[0])).toBeNull()
    expect(envVarRef(app.env[1])).toEqual({
      kind: 'configmaps',
      name: 'settings',
      key: 'mode',
      optional: undefined,
    })
    expect(envVarRef(app.env[2])).toEqual({
      kind: 'secrets',
      name: 'creds',
      key: 'password',
      optional: true,
    })
    expect(envVarRef(app.env[3])).toBeNull()
  })

  it('collects unique refs across env and envFrom', () => {
    const refs = envRefs(podEnvContainers(pod))
    expect(refs.map((r) => `${r.kind}/${r.name}`).sort()).toEqual([
      'configmaps/settings',
      'configmaps/shared-env',
      'secrets/creds',
    ])
  })
})

describe('configMapValue', () => {
  it('reads plain data values', () => {
    expect(configMapValue({ data: { mode: 'fast' } }, 'mode')).toBe('fast')
  })

  it('decodes binaryData values', () => {
    const cm = { binaryData: { cert: base64Encode('pem-content') } }
    expect(configMapValue(cm, 'cert')).toBe('pem-content')
  })

  it('returns null for missing keys', () => {
    expect(configMapValue({ data: { a: '1' } }, 'b')).toBeNull()
    expect(configMapValue({}, 'a')).toBeNull()
  })
})

describe('secretValue', () => {
  it('decodes base64 data values', () => {
    const secret = { data: { password: base64Encode('s3cret!') } }
    expect(secretValue(secret, 'password')).toBe('s3cret!')
  })

  it('returns null for missing keys or invalid base64', () => {
    expect(secretValue({ data: { a: 'x' } }, 'b')).toBeNull()
    expect(secretValue({ data: { a: '!!!not-base64!!!' } }, 'a')).toBeNull()
  })
})

describe('resolveFieldRef', () => {
  const pod = {
    metadata: {
      name: 'web-1',
      namespace: 'prod',
      labels: { app: 'web', 'app.kubernetes.io/name': 'web' },
    },
    spec: { nodeName: 'node-7' },
    status: { podIP: '10.0.0.5', podIPs: [{ ip: '10.0.0.5' }] },
  }

  it('resolves plain paths', () => {
    expect(resolveFieldRef(pod, 'metadata.name')).toBe('web-1')
    expect(resolveFieldRef(pod, 'spec.nodeName')).toBe('node-7')
    expect(resolveFieldRef(pod, 'status.podIP')).toBe('10.0.0.5')
  })

  it("resolves label/annotation index paths with quoted keys", () => {
    expect(resolveFieldRef(pod, "metadata.labels['app']")).toBe('web')
    expect(resolveFieldRef(pod, 'metadata.labels["app.kubernetes.io/name"]')).toBe('web')
  })

  it('stringifies object values', () => {
    expect(resolveFieldRef(pod, 'status.podIPs')).toBe('[{"ip":"10.0.0.5"}]')
  })

  it('returns null for missing segments', () => {
    expect(resolveFieldRef(pod, 'metadata.uid')).toBeNull()
    expect(resolveFieldRef(pod, 'status.hostIP')).toBeNull()
    expect(resolveFieldRef(pod, 'metadata.labels.name.too.deep')).toBeNull()
    expect(resolveFieldRef({}, 'metadata.name')).toBeNull()
  })
})

describe('resolveResourceFieldRef', () => {
  const resources = {
    limits: { cpu: '100m', memory: '128Mi' },
    requests: { cpu: '50m' },
  }

  it('reads raw quantities without a divisor', () => {
    expect(resolveResourceFieldRef(resources, 'limits.cpu')).toBe('100m')
    expect(resolveResourceFieldRef(resources, 'requests.cpu')).toBe('50m')
    expect(resolveResourceFieldRef(resources, 'limits.memory')).toBe('128Mi')
  })

  it('applies the divisor to numeric quantities', () => {
    expect(resolveResourceFieldRef({ limits: { cpu: '1' } }, 'limits.cpu', '1000')).toBe('1m')
    expect(resolveResourceFieldRef({ limits: { cpu: '2' } }, 'limits.cpu', '2')).toBe('1')
  })

  it('returns null when the resource is not set', () => {
    expect(resolveResourceFieldRef(resources, 'limits.gpu')).toBeNull()
    expect(resolveResourceFieldRef(undefined, 'limits.cpu')).toBeNull()
    expect(resolveResourceFieldRef(resources, 'requests.memory')).toBeNull()
  })
})

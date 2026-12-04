import { KubeConfig } from '@kubernetes/client-node'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// promisify(execFile) resolves with the callback's second argument, so the
// mock hands over the { stdout, stderr } object that runHelm destructures.
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile }))

import { HelmManager } from './helm'

function connectedKubeConfig(): KubeConfig {
  const kc = new KubeConfig()
  kc.loadFromOptions({
    clusters: [{ name: 'c', server: 'https://127.0.0.1:6443', skipTLSVerify: true }],
    users: [{ name: 'u', token: 't' }],
    contexts: [{ name: 'ctx', cluster: 'c', user: 'u' }],
    currentContext: 'ctx',
  })
  return kc
}

beforeEach(() => {
  execFile.mockReset()
  execFile.mockImplementation((_cmd, _args, _opts, cb) =>
    cb(null, { stdout: 'release "web" uninstalled\n', stderr: '' }),
  )
})

describe('helm uninstall', () => {
  it('calls helm without --output, which uninstall does not support', async () => {
    const result = await new HelmManager(connectedKubeConfig()).uninstall('web', 'shop')
    expect(execFile).toHaveBeenCalledWith(
      'helm',
      ['uninstall', 'web', '--namespace', 'shop', '--kube-context', 'ctx'],
      expect.anything(),
      expect.any(Function),
    )
    expect(result).toEqual({ message: 'release "web" uninstalled' })
  })

  it('reports helm errors with their stderr', async () => {
    execFile.mockImplementation((_cmd, _args, _opts, cb) =>
      cb(Object.assign(new Error('exit 1'), { stderr: 'Error: release: not found' })),
    )
    await expect(new HelmManager(connectedKubeConfig()).uninstall('web', 'shop')).rejects.toThrow(
      'helm uninstall failed: Error: release: not found',
    )
  })
})

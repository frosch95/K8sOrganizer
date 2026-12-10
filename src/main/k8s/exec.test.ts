import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { type AddressInfo, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { KubeConfig } from '@kubernetes/client-node'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { K8sClientManager } from './client'
import { registerK8sIpc } from './ipc'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  send: vi.fn(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      mocks.handlers.set(channel, handler),
    on: vi.fn(),
  },
}))
vi.mock('./safe-send', () => ({ sendToWindow: mocks.send }))

afterEach(() => {
  vi.restoreAllMocks()
  mocks.handlers.clear()
  mocks.send.mockReset()
})

describe('exec IPC', () => {
  it('replies and exchanges terminal data over one authenticated WebSocket upgrade', async () => {
    const server = http.createServer()
    const sockets = new Set<Socket>()
    const upgrades: { authorization: string | undefined; url: string | undefined }[] = []
    const frames: Buffer[] = []
    let terminalSocket: Socket | undefined
    let deny = false
    let hold = false
    let releaseUpgrade: (() => void) | undefined
    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    })
    server.on('upgrade', (req, socket) => {
      upgrades.push({ authorization: req.headers.authorization, url: req.url })
      if (deny) {
        socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
        return
      }
      if (socket instanceof Socket) terminalSocket = socket
      const accept = crypto
        .createHash('sha1')
        .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64')
      const acceptUpgrade = () => {
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: v4.channel.k8s.io\r\n\r\n`,
        )
        socket.write(Buffer.from([0x82, 3, 1, 0x24, 0x20]))
      }
      if (hold) releaseUpgrade = acceptUpgrade
      else acceptUpgrade()
      socket.on('data', (data: Buffer) => frames.push(data))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    const manager = new K8sClientManager()
    try {
      // Route the existing HTTPS pre-flight to this HTTP server to exercise
      // Node's real upgrade event without needing a test certificate.
      vi.spyOn(https, 'request').mockImplementation((_url, options, callback) =>
        http.request(`http://127.0.0.1:${port}`, options, callback),
      )
      const kc: KubeConfig = Reflect.get(manager, 'kc')
      kc.loadFromOptions({
        clusters: [{ name: 'cluster', server: `http://127.0.0.1:${port}`, skipTLSVerify: true }],
        users: [{ name: 'user', token: 'test-token' }],
        contexts: [{ name: 'context', cluster: 'cluster', user: 'user' }],
        currentContext: 'context',
      })
      Reflect.set(manager, 'core', {
        readNamespacedPod: async () => ({
          status: { containerStatuses: [{ name: 'container', state: { running: {} } }] },
        }),
      })
      registerK8sIpc(
        manager,
        () => null,
        join(tmpdir(), 'k8sorganizer-exec-test-analysis-runs.json'),
      )
      const handler = mocks.handlers.get(IpcChannel.ExecStart)
      expect(handler).toBeDefined()
      const result = handler?.(
        {},
        {
          streamId: 'test',
          pod: 'pod',
          namespace: 'default',
          container: 'container',
          command: ['/bin/sh'],
          tty: true,
        },
      )
      const reply = await Promise.race([
        Promise.resolve(result),
        new Promise((resolve) => setTimeout(() => resolve('reply was never sent'), 1500)),
      ])
      expect(reply).toBeNull()
      expect(upgrades).toHaveLength(1)
      expect(upgrades[0].authorization).toBe('Bearer test-token')
      expect(upgrades[0].url).toContain('/api/v1/namespaces/default/pods/pod/exec?')
      await vi.waitFor(() =>
        expect(mocks.send).toHaveBeenCalledWith(
          null,
          IpcEvent.ExecData,
          expect.objectContaining({ streamId: 'test', data: Buffer.from('$ ').toString('base64') }),
        ),
      )
      manager.writeExec('test', Buffer.from('echo ok\n'))
      manager.resizeExec('test', 80, 24)
      await vi.waitFor(() => expect(frames.length).toBeGreaterThan(0))
      await vi.waitFor(() => {
        const data = Buffer.concat(frames)
        const payloads: Buffer[] = []
        let offset = 0
        while (offset + 6 <= data.length) {
          const length = data[offset + 1] & 0x7f
          if (length > 125 || offset + 6 + length > data.length) break
          const mask = data.subarray(offset + 2, offset + 6)
          const payload = Buffer.from(data.subarray(offset + 6, offset + 6 + length))
          for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
          payloads.push(payload)
          offset += 6 + length
        }
        expect(payloads).toContainEqual(Buffer.concat([Buffer.from([0]), Buffer.from('echo ok\n')]))
        expect(payloads).toContainEqual(
          Buffer.concat([Buffer.from([4]), Buffer.from('{"Width":80,"Height":24}')]),
        )
      })
      const status = Buffer.from(JSON.stringify({ status: 'Success' }))
      terminalSocket?.write(Buffer.concat([Buffer.from([0x82, status.length + 1, 3]), status]))
      await vi.waitFor(() =>
        expect(mocks.send).toHaveBeenCalledWith(
          null,
          IpcEvent.ExecEnded,
          expect.objectContaining({ streamId: 'test', exitCode: 0 }),
        ),
      )

      deny = true
      const rejected = handler?.(
        {},
        {
          streamId: 'denied',
          pod: 'pod',
          namespace: 'default',
          container: 'container',
          command: ['/bin/sh'],
          tty: true,
        },
      )
      await expect(Promise.resolve(rejected)).rejects.toThrow('403')

      deny = false
      hold = true
      const pending = handler?.(
        {},
        {
          streamId: 'cancelled',
          pod: 'pod',
          namespace: 'default',
          container: 'container',
          command: ['/bin/sh'],
          tty: true,
        },
      )
      await vi.waitFor(() => expect(releaseUpgrade).toBeDefined())
      manager.stopExec('cancelled')
      releaseUpgrade?.()
      await expect(Promise.resolve(pending)).resolves.toBeNull()
      expect(mocks.send).not.toHaveBeenCalledWith(
        null,
        IpcEvent.ExecData,
        expect.objectContaining({ streamId: 'cancelled' }),
      )
    } finally {
      manager.disconnect()
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  })

  it('reports a non-running container without opening a session', async () => {
    const manager = new K8sClientManager()
    const kc: KubeConfig = Reflect.get(manager, 'kc')
    kc.loadFromOptions({
      clusters: [{ name: 'cluster', server: 'https://127.0.0.1' }],
      users: [{ name: 'user' }],
      contexts: [{ name: 'context', cluster: 'cluster', user: 'user' }],
      currentContext: 'context',
    })
    Reflect.set(manager, 'core', {
      readNamespacedPod: async () => ({
        status: {
          containerStatuses: [{ name: 'container', state: { waiting: { reason: 'Pending' } } }],
        },
      }),
    })
    const onData = vi.fn()
    const onEnd = vi.fn()
    await manager.startExec(
      {
        streamId: 'test',
        pod: 'pod',
        namespace: 'default',
        container: 'container',
        command: ['/bin/sh'],
        tty: true,
      },
      onData,
      onEnd,
    )
    expect(onData).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledWith(undefined, expect.stringContaining('not running'))
  })
})

import crypto from 'node:crypto'
import http from 'node:http'
import net, { type AddressInfo, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { KubeConfig } from '@kubernetes/client-node'
import { describe, expect, it, vi } from 'vitest'
import { K8sClientManager } from './client'

function decodeClientFrames(data: Buffer): Buffer[] {
  const payloads: Buffer[] = []
  let offset = 0
  while (offset + 6 <= data.length) {
    const length = data[offset + 1] & 0x7f
    if (length > 125 || offset + 6 + length > data.length) break
    const mask = data.subarray(offset + 2, offset + 6)
    const payload = Buffer.from(data.subarray(offset + 6, offset + 6 + length))
    for (let index = 0; index < payload.length; index++) payload[index] ^= mask[index % 4]
    payloads.push(payload)
    offset += 6 + length
  }
  return payloads
}

describe('port forwarding', () => {
  it('forwards TCP bytes using Kubernetes WebSocket stream framing', async () => {
    const server = http.createServer()
    const serverSockets = new Set<Socket>()
    const clientFrames: Buffer[] = []
    let upgradeRequest: http.IncomingMessage | undefined
    let upgradeSocket: Duplex | undefined
    server.on('connection', (socket) => {
      serverSockets.add(socket)
      socket.on('close', () => serverSockets.delete(socket))
    })
    server.on('upgrade', (request, socket) => {
      upgradeRequest = request
      upgradeSocket = socket
      const accept = crypto
        .createHash('sha1')
        .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64')
      const requested = String(request.headers['sec-websocket-protocol'] ?? '')
        .split(',')
        .map((protocol) => protocol.trim())
      const protocol = requested.includes('v4.channel.k8s.io') ? 'v4.channel.k8s.io' : requested[0]
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${protocol}\r\n\r\n`,
      )
      const errorStreamInitialization = Buffer.from([1, 0x1f, 0x90])
      socket.write(
        Buffer.concat([
          Buffer.from([0x82, errorStreamInitialization.length]),
          errorStreamInitialization,
        ]),
      )
      socket.on('data', (data: Buffer) => clientFrames.push(data))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const remotePort = (server.address() as AddressInfo).port
    const manager = new K8sClientManager()
    let localClient: net.Socket | undefined
    try {
      const kc: KubeConfig = Reflect.get(manager, 'kc')
      kc.loadFromOptions({
        clusters: [
          {
            name: 'cluster',
            server: `http://127.0.0.1:${remotePort}`,
            skipTLSVerify: true,
          },
        ],
        users: [{ name: 'user', token: 'test-token' }],
        contexts: [{ name: 'context', cluster: 'cluster', user: 'user' }],
        currentContext: 'context',
      })
      const listening = vi.fn()
      manager.startPortForward(
        {
          streamId: 'forward',
          pod: 'pod',
          namespace: 'default',
          containerPort: 8080,
          localPort: 0,
        },
        listening,
      )
      await vi.waitFor(() =>
        expect(listening).toHaveBeenCalledWith('listening', expect.any(Number)),
      )
      const localPort = listening.mock.calls[0][1] as number

      const received: Buffer[] = []
      localClient = net.createConnection({ host: '127.0.0.1', port: localPort })
      localClient.on('data', (data) => received.push(Buffer.from(data)))
      await new Promise<void>((resolve, reject) => {
        localClient?.once('connect', resolve)
        localClient?.once('error', reject)
      })
      localClient.write(Buffer.from('request'))

      await vi.waitFor(() => {
        const payloads = decodeClientFrames(Buffer.concat(clientFrames))
        expect(payloads).toContainEqual(Buffer.from([0, ...Buffer.from('request')]))
      })
      expect(upgradeRequest?.headers.authorization).toBe('Bearer test-token')
      expect(upgradeRequest?.url).toBe('/api/v1/namespaces/default/pods/pod/portforward?ports=8080')

      const response = Buffer.concat([Buffer.from([0, 0x1f, 0x90]), Buffer.from('response')])
      upgradeSocket?.write(Buffer.concat([Buffer.from([0x82, response.length]), response]))
      await vi.waitFor(() => expect(Buffer.concat(received).toString()).toBe('response'))
    } finally {
      localClient?.destroy()
      manager.stopPortForward('forward')
      for (const socket of serverSockets) socket.destroy()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  })
})

/** Minimal API server that accepts port-forward upgrades and records them. */
async function upgradeRecorder() {
  const upgrades: string[] = []
  const sockets = new Set<Duplex>()
  const server = http.createServer()
  server.on('upgrade', (request, socket) => {
    sockets.add(socket)
    upgrades.push(String(request.url))
    const accept = crypto
      .createHash('sha1')
      .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: v4.channel.k8s.io\r\n\r\n`,
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    upgrades,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      for (const s of sockets) s.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

describe('port forwards across cluster switches', () => {
  it('stay pinned to the cluster they were started in and are listed with it', async () => {
    const clusterA = await upgradeRecorder()
    const clusterB = await upgradeRecorder()
    const manager = new K8sClientManager()
    const changes = vi.fn()
    manager.onPortForwards(changes)
    let client: net.Socket | undefined
    try {
      const kc: KubeConfig = Reflect.get(manager, 'kc')
      kc.loadFromOptions({
        clusters: [
          { name: 'a', server: clusterA.url, skipTLSVerify: true },
          { name: 'b', server: clusterB.url, skipTLSVerify: true },
        ],
        users: [{ name: 'user', token: 'test-token' }],
        contexts: [
          { name: 'ctx-a', cluster: 'a', user: 'user' },
          { name: 'ctx-b', cluster: 'b', user: 'user' },
        ],
        currentContext: 'ctx-a',
      })
      const listening = vi.fn()
      manager.startPortForward(
        {
          streamId: 'fwd',
          pod: 'web',
          namespace: 'shop',
          container: 'app',
          containerPort: 8080,
          localPort: 0,
        },
        listening,
      )
      await vi.waitFor(() =>
        expect(listening).toHaveBeenCalledWith('listening', expect.any(Number)),
      )
      const localPort = listening.mock.calls[0][1] as number
      const expected = {
        streamId: 'fwd',
        context: 'ctx-a',
        namespace: 'shop',
        pod: 'web',
        container: 'app',
        containerPort: 8080,
        localPort,
      }
      expect(manager.listPortForwards()).toEqual([expected])
      expect(changes).toHaveBeenLastCalledWith([expected])

      // The user selects another cluster; the forward must keep using cluster A.
      kc.setCurrentContext('ctx-b')
      client = net.createConnection({ host: '127.0.0.1', port: localPort })
      await new Promise<void>((resolve, reject) => {
        client?.once('connect', resolve)
        client?.once('error', reject)
      })
      await vi.waitFor(() => expect(clusterA.upgrades).toHaveLength(1))
      expect(clusterA.upgrades[0]).toBe('/api/v1/namespaces/shop/pods/web/portforward?ports=8080')
      expect(clusterB.upgrades).toHaveLength(0)

      manager.stopPortForward('fwd')
      expect(manager.listPortForwards()).toEqual([])
      expect(changes).toHaveBeenLastCalledWith([])
    } finally {
      client?.destroy()
      manager.stopPortForward('fwd')
      await clusterA.close()
      await clusterB.close()
    }
  })
})

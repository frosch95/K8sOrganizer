import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { CoreV1Api, type KubeConfig, Watch } from '@kubernetes/client-node'
import type { HelmInstallArgs, HelmReleaseDetail, HelmReleaseInfo } from '@shared/ipc'
import { stringify as stringifyYaml } from 'yaml'

const execFileAsync = promisify(execFile)

/** Shape of the decoded `release` field of a sh.helm.release.v1.* Secret. */
interface HelmReleasePayload {
  name: string
  namespace: string
  version: string
  info?: { status?: string; last_deployed?: string; notes?: string }
  chart?: { metadata?: { name?: string; version?: string; appVersion?: string } }
  manifest?: string
  config?: unknown
}

interface HelmSecret {
  metadata?: {
    name?: string
    namespace?: string
    labels?: Record<string, string>
  }
  data?: Record<string, string>
}

/** Tries gunzip-then-JSON and plain-JSON on a buffer; null if neither works. */
function tryDecode(buf: Buffer): HelmReleasePayload | null {
  try {
    return JSON.parse(zlib.gunzipSync(buf).toString('utf8')) as HelmReleasePayload
  } catch {
    // not gzipped — maybe plain JSON
  }
  try {
    return JSON.parse(buf.toString('utf8')) as HelmReleasePayload
  } catch {
    return null
  }
}

/**
 * Decodes the `release` field of a helm release Secret. Depending on the
 * helm version the payload is gzip-compressed or plain JSON, and some
 * versions base64-encode the result once more ("H4sI..." = base64 of gzip).
 * We therefore base64-decode repeatedly until gunzip or JSON parsing works.
 */
export function decodeReleaseSecret(releaseField: string): HelmReleasePayload {
  let buf = Buffer.from(releaseField, 'base64')
  for (let i = 0; i < 3; i++) {
    const decoded = tryDecode(buf)
    if (decoded) return decoded
    const text = buf.toString('utf8')
    if (!/^[A-Za-z0-9+/=\s]+$/.test(text)) break
    buf = Buffer.from(text, 'base64')
  }
  throw new Error('release secret is neither gzipped nor plain JSON (possibly double base64)')
}

function toInfo(secret: HelmSecret, payload: HelmReleasePayload): HelmReleaseInfo {
  const chartMeta = payload.chart?.metadata
  return {
    name: payload.name || secret.metadata?.labels?.name || '',
    namespace: payload.namespace || secret.metadata?.namespace || '',
    revision: Number(payload.version ?? secret.metadata?.labels?.version ?? 0),
    status: payload.info?.status ?? secret.metadata?.labels?.status ?? 'unknown',
    chart: chartMeta ? `${chartMeta.name}-${chartMeta.version}` : '-',
    appVersion: chartMeta?.appVersion,
    updated: payload.info?.last_deployed,
  }
}

/**
 * Reads Helm releases from their owner=helm Secrets through the Kubernetes
 * API (no helm binary needed) and runs install/upgrade/uninstall through
 * the helm CLI with the current kube context.
 */
export class HelmManager {
  private core?: CoreV1Api
  private watchController?: AbortController

  constructor(private kc: KubeConfig) {}

  private requireCore(): CoreV1Api {
    if (!this.core) {
      if (!this.kc.getCurrentCluster()) throw new Error('Not connected to a cluster')
      this.core = this.kc.makeApiClient(CoreV1Api)
    }
    return this.core
  }

  private async listReleaseSecrets(namespace?: string): Promise<HelmSecret[]> {
    const core = this.requireCore()
    const res = namespace
      ? await core.listNamespacedSecret({ namespace, labelSelector: 'owner=helm' })
      : await core.listSecretForAllNamespaces({ labelSelector: 'owner=helm' })
    return (res.items ?? []) as HelmSecret[]
  }

  async listReleases(namespace?: string): Promise<HelmReleaseInfo[]> {
    const secrets = await this.listReleaseSecrets(namespace)
    const releases: HelmReleaseInfo[] = []
    for (const secret of secrets) {
      if (!secret.data?.release) continue
      try {
        releases.push(toInfo(secret, decodeReleaseSecret(secret.data.release)))
      } catch (err) {
        console.error(`Failed to decode helm release secret ${secret.metadata?.name}:`, err)
      }
    }
    return releases.sort((a, b) => a.name.localeCompare(b.name))
  }

  async releaseDetail(name: string, namespace: string): Promise<HelmReleaseDetail> {
    const secrets = (await this.listReleaseSecrets(namespace)).filter(
      (s) => s.metadata?.labels?.name === name && s.data?.release,
    )
    if (secrets.length === 0) {
      throw new Error(`Helm release not found: ${namespace}/${name}`)
    }
    const decoded = secrets.map((s) => ({
      secret: s,
      payload: decodeReleaseSecret(s.data?.release as string),
    }))
    decoded.sort((a, b) => Number(b.payload.version) - Number(a.payload.version))
    const latest = decoded[0]
    const info = toInfo(latest.secret, latest.payload)
    return {
      ...info,
      manifest: latest.payload.manifest ?? '',
      values: latest.payload.config ? stringifyYaml(latest.payload.config) : '',
      notes: latest.payload.info?.notes,
      history: decoded.map(({ secret, payload }) => toInfo(secret, payload)),
    }
  }

  /**
   * Watches the owner=helm secrets cluster-wide and reports the full
   * release list on every change. Reconnects automatically on stream errors.
   */
  startWatch(onChange: (releases: HelmReleaseInfo[]) => void): void {
    this.stopWatch()
    const watch = new Watch(this.kc)
    let controller: AbortController | undefined
    const emit = async () => {
      try {
        onChange(await this.listReleases())
      } catch (err) {
        console.error('Helm watch refresh failed:', err)
      }
    }
    void watch
      .watch(
        '/api/v1/secrets?labelSelector=owner%3Dhelm',
        { watch: true },
        () => void emit(),
        (err) => {
          if (controller?.signal.aborted || !this.watchController) return
          console.error('Helm watch stream error, reconnecting:', err)
          setTimeout(() => {
            if (this.watchController === controller && !controller?.signal.aborted) {
              this.startWatch(onChange)
            }
          }, 2000)
        },
      )
      .then((c) => {
        controller = c
        this.watchController = c
      })
      .catch((err) => console.error('Helm watch setup failed:', err))
    void emit()
  }

  stopWatch(): void {
    this.watchController?.abort()
    this.watchController = undefined
  }

  /** Runs the helm CLI with the current kube context; fails clearly if helm is missing. */
  private async runHelm(args: string[]): Promise<string> {
    const context = this.kc.getCurrentContext()
    if (!context) throw new Error('Not connected to a cluster')
    try {
      const { stdout } = await execFileAsync('helm', [...args, '--kube-context', context], {
        maxBuffer: 32 * 1024 * 1024,
      })
      return stdout
    } catch (err) {
      const e = err as { code?: string | number; stderr?: string; message?: string }
      if (e.code === 'ENOENT') {
        throw new Error(
          'helm CLI not found on PATH. Install helm to use install/upgrade/uninstall.',
        )
      }
      throw new Error(`helm ${args[0]} failed: ${e.stderr ?? e.message ?? String(err)}`)
    }
  }

  private valuesFile(valuesYaml?: string): string[] {
    if (!valuesYaml?.trim()) return []
    const path = join(tmpdir(), `k8sorganizer-helm-values-${Date.now()}.yaml`)
    writeFileSync(path, valuesYaml)
    return ['--values', path]
  }

  async install(args: HelmInstallArgs): Promise<unknown> {
    const stdout = await this.runHelm([
      'install',
      args.name,
      args.chart,
      '--namespace',
      args.namespace,
      '--wait',
      '-o',
      'json',
      ...this.valuesFile(args.valuesYaml),
    ])
    return JSON.parse(stdout || '{}')
  }

  async upgrade(args: HelmInstallArgs): Promise<unknown> {
    const stdout = await this.runHelm([
      'upgrade',
      args.name,
      args.chart,
      '--namespace',
      args.namespace,
      '--wait',
      '-o',
      'json',
      ...this.valuesFile(args.valuesYaml),
    ])
    return JSON.parse(stdout || '{}')
  }

  async uninstall(name: string, namespace: string): Promise<unknown> {
    const stdout = await this.runHelm(['uninstall', name, '--namespace', namespace, '-o', 'json'])
    return JSON.parse(stdout || '{}')
  }
}

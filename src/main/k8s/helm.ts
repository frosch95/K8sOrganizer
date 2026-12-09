import { execFile } from 'node:child_process'
import { unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { CoreV1Api, type KubeConfig } from '@kubernetes/client-node'
import type { HelmInstallArgs, HelmReleaseDetail, HelmReleaseInfo } from '@shared/ipc'
import { stringify as stringifyYaml } from 'yaml'
import { createWatchFn, type ManagedWatch, startManagedWatch } from './managed-watch'
import { type ListResult, listAllPages } from './paging'

const HELM_SELECTOR = 'owner=helm'

/** helm output can be large (release manifests); allow up to 32 MB. */
const MAX_CLI_OUTPUT = 32 * 1024 * 1024

/**
 * Label selector for Helm release secrets. Release names are DNS-1123 labels
 * (no commas or operators), so interpolating them is safe.
 */
export function helmLabelSelector(releaseName?: string): string {
  return releaseName ? `${HELM_SELECTOR},name=${releaseName}` : HELM_SELECTOR
}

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

/**
 * Keeps one secret per release (namespace + name label): the one with the
 * highest revision. Helm keeps up to 10 revisions per release by default.
 * Secrets without the name/version labels are kept as they are.
 */
export function latestRevisionSecrets<S extends HelmSecret>(secrets: S[]): S[] {
  const latest = new Map<string, { secret: S; revision: number }>()
  const unlabelled: S[] = []
  for (const secret of secrets) {
    const labels = secret.metadata?.labels
    const revision = Number(labels?.version)
    if (!labels?.name || !Number.isFinite(revision)) {
      unlabelled.push(secret)
      continue
    }
    const key = `${secret.metadata?.namespace ?? ''}/${labels.name}`
    const current = latest.get(key)
    if (!current || revision > current.revision) latest.set(key, { secret, revision })
  }
  return [...[...latest.values()].map((l) => l.secret), ...unlabelled]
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
  private watchHandle?: ManagedWatch
  private inflightList?: Promise<ListResult<HelmReleaseInfo>>

  constructor(private kc: KubeConfig) {}

  private requireCore(): CoreV1Api {
    if (!this.core) {
      if (!this.kc.getCurrentCluster()) throw new Error('Not connected to a cluster')
      this.core = this.kc.makeApiClient(CoreV1Api)
    }
    return this.core
  }

  /** Release secrets (paged), optionally narrowed to one namespace and one release name. */
  private listReleaseSecrets(namespace?: string, name?: string): Promise<ListResult<HelmSecret>> {
    const core = this.requireCore()
    const labelSelector = helmLabelSelector(name)
    return listAllPages<HelmSecret>((p) =>
      namespace
        ? core.listNamespacedSecret({ namespace, labelSelector, ...p })
        : core.listSecretForAllNamespaces({ labelSelector, ...p }),
    )
  }

  async listReleases(namespace?: string): Promise<HelmReleaseInfo[]> {
    return (await this.listReleasesWithVersion(namespace)).items
  }

  /**
   * Current releases plus the resourceVersion of the underlying secret list.
   * Concurrent cluster-wide calls share one request (the view's initial
   * fetch and the watch's initial list happen together).
   */
  listReleasesWithVersion(namespace?: string): Promise<ListResult<HelmReleaseInfo>> {
    if (namespace) return this.fetchReleases(namespace)
    if (!this.inflightList) {
      this.inflightList = this.fetchReleases().finally(() => {
        this.inflightList = undefined
      })
    }
    return this.inflightList
  }

  private async fetchReleases(namespace?: string): Promise<ListResult<HelmReleaseInfo>> {
    const { items: secrets, resourceVersion } = await this.listReleaseSecrets(namespace)
    const releases: HelmReleaseInfo[] = []
    // Only the newest revision is shown; decoding (gunzip + JSON of the full
    // manifest) every revision of every release would be wasted work.
    for (const secret of latestRevisionSecrets(secrets)) {
      if (!secret.data?.release) continue
      try {
        releases.push(toInfo(secret, decodeReleaseSecret(secret.data.release)))
      } catch (err) {
        console.error(`Failed to decode helm release secret ${secret.metadata?.name}:`, err)
      }
    }
    releases.sort((a, b) => a.name.localeCompare(b.name) || a.namespace.localeCompare(b.namespace))
    return { items: releases, resourceVersion }
  }

  async releaseDetail(name: string, namespace: string): Promise<HelmReleaseDetail> {
    // Server-side filter on the release's name label: only this release's
    // revisions are transferred, not every release secret in the namespace.
    const secrets = (await this.listReleaseSecrets(namespace, name)).items.filter(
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
   * release list on every change (coalesced). See startManagedWatch for the
   * reconnect and stop semantics.
   */
  startWatch(onChange: (releases: HelmReleaseInfo[]) => void): void {
    this.stopWatch()
    this.watchHandle = startManagedWatch({
      watch: createWatchFn(this.kc),
      path: `/api/v1/secrets?labelSelector=${encodeURIComponent(HELM_SELECTOR)}`,
      list: () => this.listReleasesWithVersion(),
      onSnapshot: onChange,
      label: 'helm releases',
    })
  }

  stopWatch(): void {
    this.watchHandle?.stop()
    this.watchHandle = undefined
  }

  /** Runs the helm CLI with the current kube context; fails clearly if helm is missing. */
  private async runHelm(args: string[]): Promise<string> {
    const context = this.kc.getCurrentContext()
    if (!context) throw new Error('Not connected to a cluster')
    try {
      const { stdout } = await execFileAsync('helm', [...args, '--kube-context', context], {
        maxBuffer: MAX_CLI_OUTPUT,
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

  /** Writes the values YAML to a temp file; returns the args and a cleanup fn. */
  private valuesFile(valuesYaml?: string): { args: string[]; cleanup: () => void } {
    if (!valuesYaml?.trim()) return { args: [], cleanup: () => {} }
    const path = join(tmpdir(), `k8sorganizer-helm-values-${Date.now()}.yaml`)
    writeFileSync(path, valuesYaml)
    return {
      args: ['--values', path],
      cleanup: () => {
        try {
          unlinkSync(path)
        } catch {
          // temp file already gone — ignore
        }
      },
    }
  }

  /** Shared install/upgrade: the CLI verb differs, everything else is identical. */
  private async mutate(verb: 'install' | 'upgrade', args: HelmInstallArgs): Promise<unknown> {
    const values = this.valuesFile(args.valuesYaml)
    try {
      const stdout = await this.runHelm([
        verb,
        args.name,
        args.chart,
        '--namespace',
        args.namespace,
        '--wait',
        '-o',
        'json',
        ...values.args,
      ])
      return JSON.parse(stdout || '{}')
    } finally {
      values.cleanup()
    }
  }

  async install(args: HelmInstallArgs): Promise<unknown> {
    return this.mutate('install', args)
  }

  async upgrade(args: HelmInstallArgs): Promise<unknown> {
    return this.mutate('upgrade', args)
  }

  /**
   * Unlike install/upgrade, `helm uninstall` has no --output flag; it only
   * prints a status line ("release "x" uninstalled"), which is returned.
   */
  async uninstall(name: string, namespace: string): Promise<{ message: string }> {
    const stdout = await this.runHelm(['uninstall', name, '--namespace', namespace])
    return { message: stdout.trim() }
  }
}

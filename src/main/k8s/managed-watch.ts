import { type KubeConfig, Watch } from '@kubernetes/client-node'
import { coalesce, WATCH_REFRESH_DELAY_MS } from './coalesce'
import type { ListResult } from './paging'

/** Signature of @kubernetes/client-node's Watch#watch. */
export type WatchFn = (
  path: string,
  queryParams: Record<string, string | number | boolean | undefined>,
  callback: (phase: string, apiObj: unknown, watchObj?: unknown) => void,
  done: (err: unknown) => void,
) => Promise<AbortController>

export interface ManagedWatch {
  stop(): void
}

const RECONNECT_BASE_MS = 2000
const RECONNECT_MAX_MS = 60_000

/**
 * The server ends each watch stream cleanly after this long; we then resume
 * from the last resourceVersion (cheap, no re-list).
 */
export const WATCH_SERVER_TIMEOUT_SECONDS = 300

/**
 * Client-side inactivity timeout. Watch defaults to 30 s, but a quiet stream
 * (e.g. Helm release secrets) only receives a bookmark about once a minute,
 * so the default aborts healthy streams every 30 s. Two minutes stays above
 * the bookmark interval and still detects dead connections.
 */
export const WATCH_INACTIVITY_TIMEOUT_MS = 120_000

/** A Watch#watch bound to a fresh Watch with the inactivity timeout above. */
export function createWatchFn(kc: KubeConfig): WatchFn {
  const watch = new Watch(kc)
  // requestTimeoutMs is private in the typings but is a plain instance field.
  ;(watch as unknown as { requestTimeoutMs: number }).requestTimeoutMs = WATCH_INACTIVITY_TIMEOUT_MS
  return watch.watch.bind(watch)
}

function isTimeout(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === 'TimeoutError'
}

/** HTTP 410 Gone: the resourceVersion we tried to resume from has been compacted away. */
function isGone(value: unknown): boolean {
  const v = value as { code?: unknown; statusCode?: unknown } | null | undefined
  return v?.code === 410 || v?.statusCode === 410
}

function resourceVersionOf(obj: unknown): string | undefined {
  const rv = (obj as { metadata?: { resourceVersion?: unknown } } | null)?.metadata?.resourceVersion
  return typeof rv === 'string' && rv ? rv : undefined
}

/**
 * Runs a Kubernetes watch that delivers full list snapshots:
 * - it lists first and starts the watch at that list's resourceVersion, so
 *   the server does not replay an ADDED event for every existing object,
 * - bookmarks keep the resume point current; after the server ends a stream
 *   the watch resumes from there without re-listing,
 * - a 410 Gone (resume point expired) leads to a fresh list + watch,
 * - change events trigger a coalesced re-list (at most one in flight),
 * - snapshots are never delivered after stop(), nor out of order,
 * - stop() works even while connecting: the connection is aborted as soon
 *   as it is established,
 * - failures back off exponentially (2 s … 60 s).
 *
 * Watch#watch aborts its own controller before calling `done`, so the abort
 * state cannot tell our own stop() apart from a server close — `stopped`
 * and the per-connection `superseded` flag are the only sources of truth.
 */
export function startManagedWatch<T>(opts: {
  watch: WatchFn
  path: string
  list: () => Promise<ListResult<T>>
  onSnapshot: (items: T[]) => void
  label: string
  refreshDelayMs?: number
}): ManagedWatch {
  let stopped = false
  let resourceVersion: string | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  /** Supersedes the current connection (used on stop and on 410). */
  let dropConnection: (() => void) | undefined
  // Ordering: a slower, older list must not overwrite a newer snapshot.
  let listSeq = 0
  let deliveredSeq = 0

  const listAndDeliver = async (): Promise<boolean> => {
    const seq = ++listSeq
    try {
      const result = await opts.list()
      if (stopped || seq < deliveredSeq) return false
      deliveredSeq = seq
      if (result.resourceVersion) resourceVersion = result.resourceVersion
      opts.onSnapshot(result.items)
      return true
    } catch (err) {
      if (!stopped) console.error(`Watch refresh failed for ${opts.label}:`, err)
      return false
    }
  }

  const refresh = coalesce(async () => {
    await listAndDeliver()
  }, opts.refreshDelayMs ?? WATCH_REFRESH_DELAY_MS)

  const retryLater = (action: () => void) => {
    if (retryTimer !== undefined) return
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** failures, RECONNECT_MAX_MS)
    failures++
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      if (!stopped) action()
    }, delay)
  }

  /** Fresh start: list, then watch from the list's resourceVersion. */
  const restart = async () => {
    dropConnection?.()
    resourceVersion = undefined
    if (await listAndDeliver()) connect()
    else if (!stopped) retryLater(() => void restart())
  }

  const connect = () => {
    let superseded = false
    let established = false
    let controller: AbortController | undefined
    dropConnection = () => {
      superseded = true
      controller?.abort()
    }
    const active = () => !stopped && !superseded

    const params: Record<string, string | number | boolean> = {
      allowWatchBookmarks: true,
      timeoutSeconds: WATCH_SERVER_TIMEOUT_SECONDS,
    }
    if (resourceVersion) params.resourceVersion = resourceVersion

    opts
      .watch(
        opts.path,
        params,
        (phase, obj) => {
          if (!active()) return
          if (phase === 'ERROR') {
            if (isGone(obj)) {
              void restart()
            } else {
              console.error(`Watch error event for ${opts.label}:`, obj)
            }
            return
          }
          const rv = resourceVersionOf(obj)
          if (rv) resourceVersion = rv
          if (phase !== 'BOOKMARK') refresh()
        },
        (err) => {
          if (!active()) return
          if (isGone(err)) {
            void restart()
            return
          }
          if (established) {
            failures = 0
            // A clean server close (timeoutSeconds) or an inactivity timeout
            // is routine; only unexpected stream errors are worth a warning.
            if (err && !isTimeout(err)) {
              console.warn(`Watch stream for ${opts.label} ended, resuming:`, err)
            }
            retryLater(connect)
          } else {
            console.error(`Watch setup failed for ${opts.label}:`, err)
            retryLater(connect)
          }
        },
      )
      .then(
        (c) => {
          if (!active()) {
            c.abort()
            return
          }
          controller = c
          // Watch#watch resolves after done() on setup failure; the returned
          // controller is then already aborted.
          established = !c.signal.aborted
          if (established) failures = 0
        },
        (err) => {
          // Thrown before a request was made (e.g. no active cluster).
          if (!active()) return
          console.error(`Watch setup failed for ${opts.label}:`, err)
          retryLater(connect)
        },
      )
  }

  void restart()

  return {
    stop() {
      stopped = true
      refresh.cancel()
      if (retryTimer !== undefined) clearTimeout(retryTimer)
      retryTimer = undefined
      dropConnection?.()
    },
  }
}

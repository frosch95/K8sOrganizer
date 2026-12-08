import { create } from 'zustand'

/** One failed item from a bulk operation, with enough info to retry it alone. */
export interface BulkFailure<T> {
  key: string
  message: string
  item: T
}

export interface BulkSummary<T> {
  ok: number
  failed: number
  failures: BulkFailure<T>[]
}

/**
 * Runs `op` for each item one after another and collects the failures;
 * a failing item does not stop the others.
 */
export async function runSequentially<T>(
  items: readonly T[],
  op: (item: T) => Promise<unknown>,
  keyOf: (item: T) => string,
  onProgress?: (done: number, total: number) => void,
): Promise<BulkSummary<T>> {
  const failures: BulkFailure<T>[] = []
  let ok = 0
  let done = 0
  for (const item of items) {
    try {
      await op(item)
      ok++
    } catch (err) {
      failures.push({ key: keyOf(item), message: errorText(err), item })
    }
    done++
    onProgress?.(done, items.length)
  }
  return { ok, failed: failures.length, failures }
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Status of the last bulk action of one view. */
export interface BulkViewState {
  running: boolean
  progress: { done: number; total: number } | null
  result: { ok: number; failed: number } | null
  failures: BulkFailure<unknown>[]
}

const EMPTY_BULK_STATE: BulkViewState = {
  running: false,
  progress: null,
  result: null,
  failures: [],
}

interface BulkStore {
  /** Bulk status per view key (e.g. "context|pods"). */
  views: Record<string, BulkViewState>
  update: (viewKey: string, fn: (prev: BulkViewState) => BulkViewState) => void
  clear: (viewKey: string) => void
}

/**
 * Bulk status per view, so the result line belongs to the view the action
 * ran in: it disappears when switching to another view and is back when
 * returning. Lives outside the components, which unmount or are reused for
 * other views.
 */
export const useBulkStore = create<BulkStore>((set) => ({
  views: {},
  update: (viewKey, fn) =>
    set((s) => ({ views: { ...s.views, [viewKey]: fn(s.views[viewKey] ?? EMPTY_BULK_STATE) } })),
  clear: (viewKey) =>
    set((s) => {
      const { [viewKey]: _removed, ...rest } = s.views
      return { views: rest }
    }),
}))

/** The action last run per view, so individual failures can be retried with it. */
const opsByView = new Map<string, (item: unknown) => Promise<unknown>>()

/**
 * State of a bulk action on the selected rows of a table: progress while it
 * runs, the result afterwards, and the failed items, each retryable alone.
 * The state is kept per `viewKey`; an action keeps reporting to the view it
 * was started in even if the user switches views meanwhile.
 * `onSettled` runs after the action and after each retry (e.g. to refetch).
 */
export function useBulkOperation<T>(
  viewKey: string,
  keyOf: (item: T) => string,
  onSettled: () => Promise<void>,
) {
  const state = useBulkStore((s) => s.views[viewKey]) ?? EMPTY_BULK_STATE
  const update = useBulkStore((s) => s.update)
  const clear = useBulkStore((s) => s.clear)

  const run = async (items: readonly T[], op: (item: T) => Promise<unknown>) => {
    const key = viewKey
    opsByView.set(key, op as (item: unknown) => Promise<unknown>)
    update(key, () => ({
      running: true,
      progress: { done: 0, total: items.length },
      result: null,
      failures: [],
    }))
    const summary = await runSequentially(items, op, keyOf, (done, total) =>
      update(key, (prev) => ({ ...prev, progress: { done, total } })),
    )
    update(key, () => ({
      running: false,
      progress: null,
      result: { ok: summary.ok, failed: summary.failed },
      failures: summary.failures,
    }))
    await onSettled()
  }

  const retry = async (failure: BulkFailure<T>) => {
    const key = viewKey
    const op = opsByView.get(key)
    if (!op) return
    try {
      await op(failure.item)
      update(key, (prev) => ({
        ...prev,
        failures: prev.failures.filter((f) => f.key !== failure.key),
      }))
      await onSettled()
    } catch (err) {
      const message = errorText(err)
      update(key, (prev) => ({
        ...prev,
        failures: prev.failures.map((f) => (f.key === failure.key ? { ...f, message } : f)),
      }))
    }
  }

  /** Closes the result line (and its failure list) of this view. */
  const dismiss = () => {
    if (state.running) return
    opsByView.delete(viewKey)
    clear(viewKey)
  }

  return {
    running: state.running,
    progress: state.progress,
    result: state.result,
    failures: state.failures as BulkFailure<T>[],
    run,
    retry,
    dismiss,
  }
}

export type BulkOperation<T> = ReturnType<typeof useBulkOperation<T>>

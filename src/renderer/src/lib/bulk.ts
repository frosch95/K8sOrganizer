import { useRef, useState } from 'react'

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

/**
 * State of a bulk action on the selected rows of a table: progress while it
 * runs, the result afterwards, and the failed items, each retryable alone.
 * `onSettled` runs after the action and after each retry (e.g. to refetch).
 */
export function useBulkOperation<T>(keyOf: (item: T) => string, onSettled: () => Promise<void>) {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<{ ok: number; failed: number } | null>(null)
  const [failures, setFailures] = useState<BulkFailure<T>[]>([])
  // The action last run, so individual failures can be retried with it.
  const opRef = useRef<((item: T) => Promise<unknown>) | null>(null)

  const run = async (items: readonly T[], op: (item: T) => Promise<unknown>) => {
    opRef.current = op
    setRunning(true)
    setFailures([])
    setResult(null)
    setProgress({ done: 0, total: items.length })
    const summary = await runSequentially(items, op, keyOf, (done, total) =>
      setProgress({ done, total }),
    )
    setResult({ ok: summary.ok, failed: summary.failed })
    setProgress(null)
    setFailures(summary.failures)
    setRunning(false)
    await onSettled()
  }

  const retry = async (failure: BulkFailure<T>) => {
    const op = opRef.current
    if (!op) return
    try {
      await op(failure.item)
      setFailures((prev) => prev.filter((f) => f.key !== failure.key))
      await onSettled()
    } catch (err) {
      const message = errorText(err)
      setFailures((prev) => prev.map((f) => (f.key === failure.key ? { ...f, message } : f)))
    }
  }

  return { running, progress, result, failures, run, retry }
}

export type BulkOperation<T> = ReturnType<typeof useBulkOperation<T>>

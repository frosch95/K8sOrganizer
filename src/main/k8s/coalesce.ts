/** Debounce for watch-triggered re-lists. */
export const WATCH_REFRESH_DELAY_MS = 250

export interface CoalescedTrigger {
  (): void
  cancel(): void
}

/**
 * Wraps an async task so that bursts of triggers result in as few runs as
 * possible: a trigger schedules a run after `delayMs`, at most one run is in
 * flight at a time, and triggers arriving during a run cause exactly one
 * follow-up run once it finishes.
 *
 * Used for watch-driven re-lists: a watch started without a resourceVersion
 * emits a synthetic ADDED event per existing object, and busy clusters emit
 * many MODIFIED events per second. Re-listing on every event floods the API
 * server with concurrent (potentially multi-MB) list requests.
 */
export function coalesce(task: () => Promise<void>, delayMs: number): CoalescedTrigger {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let pending = false
  let cancelled = false

  const run = async () => {
    timer = undefined
    if (cancelled) return
    running = true
    pending = false
    try {
      await task()
    } catch {
      // The task is responsible for its own error reporting.
    } finally {
      running = false
      if (pending && !cancelled) schedule()
    }
  }

  const schedule = () => {
    if (timer === undefined) timer = setTimeout(() => void run(), delayMs)
  }

  const trigger = (() => {
    if (cancelled) return
    if (running) {
      pending = true
      return
    }
    schedule()
  }) as CoalescedTrigger

  trigger.cancel = () => {
    cancelled = true
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  return trigger
}

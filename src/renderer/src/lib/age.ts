import { useEffect, useState } from 'react'

/** Ages below this are shown with seconds ("3m12s") and refreshed every second. */
export const SECONDS_PRECISION_MS = 10 * 60_000

/**
 * kubectl-style age: "45s", "3m12s" below 10 minutes, then "42m", "5h"
 * (below 48 hours) and "12d".
 */
export function formatAge(ageMs: number): string {
  const secs = Math.max(0, Math.floor(ageMs / 1000))
  const mins = Math.floor(secs / 60)
  if (ageMs < SECONDS_PRECISION_MS) return mins === 0 ? `${secs}s` : `${mins}m${secs % 60}s`
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 48) return `${hrs}h`
  return `${Math.floor(hrs / 24)}d`
}

/** Age text for an ISO timestamp, or "-" without one. */
export function ageOf(timestamp: string | undefined, now = Date.now()): string {
  if (!timestamp) return '-'
  const ms = new Date(timestamp).getTime()
  return Number.isNaN(ms) ? '-' : formatAge(now - ms)
}

/** Full local date and time of an ISO timestamp (for the age tooltip), or undefined. */
export function dateOf(timestamp: string | undefined): string | undefined {
  if (!timestamp) return undefined
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? undefined : date.toLocaleString()
}

/** How often ages must be redrawn, given the newest timestamp shown (ms). */
export function ageRefreshInterval(newest: number | null, now = Date.now()): number {
  return newest !== null && now - newest < SECONDS_PRECISION_MS ? 1000 : 30_000
}

/**
 * Re-renders the caller so displayed ages keep counting: every second while
 * something younger than 10 minutes is shown, otherwise every 30 seconds.
 */
export function useAgeTicker(timestamps: readonly (string | undefined)[]): void {
  const [, setTick] = useState(0)
  let newest: number | null = null
  for (const ts of timestamps) {
    const ms = ts ? new Date(ts).getTime() : Number.NaN
    if (!Number.isNaN(ms) && (newest === null || ms > newest)) newest = ms
  }
  const interval = ageRefreshInterval(newest)
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), interval)
    return () => clearInterval(id)
  }, [interval])
}

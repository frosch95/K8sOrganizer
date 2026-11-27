# ADR-0003: Watch events trigger a full re-list, not incremental deltas

Status: accepted

Live updates use Kubernetes server-side watch streams (`Watch` from `@kubernetes/client-node`), but a watch event does not apply the delta to the UI. Instead it triggers a full re-list of that resource type and pushes the complete item list as a snapshot to the renderer, which invalidates its TanStack Query cache (`src/main/k8s/client.ts` `startWatch`, `src/renderer/src/components/ResourceTable.tsx`).

**Considered options:**

- Applying ADDED/MODIFIED/DELETED deltas incrementally in the renderer: less data over IPC, but the UI state must mirror the watch bookkeeping (resourceVersion, reconnects, missed events) — a classic source of drift between what the server has and what the UI shows.
- Polling with `setInterval`: simplest, but stale by design and hammers the API server.

**Consequences:** Slightly more data per update, but the renderer's list is always exactly what a fresh API call would return. Reconnects are free because a re-list needs no watch state. Watch errors trigger a reconnect with backoff in the main process.

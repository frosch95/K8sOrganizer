# ADR-0005: Server state and UI state are managed by different tools

Status: accepted

The renderer separates two kinds of state: cluster data (resource lists, connection info) is managed by TanStack Query, and pure UI state (selected cluster, selected resource type, selected row) is managed by a Zustand store (`src/renderer/src/store/ui.ts`).

**Considered options:**

- Everything in Zustand: no cache invalidation semantics for server data; we would hand-roll refetch/dedup logic.
- Everything in TanStack Query: possible, but UI selection state doesn't belong in a server cache and would pollute query keys.

**Consequences:** Watch snapshots invalidate `['resources']` queries; selection changes are synchronous store updates. The boundary is: if it comes from the cluster, it's a query; if it's what the user clicked, it's the store.

# ADR-0009: Generic resource model via static kind/plural/path maps

Status: accepted

Every supported resource type is just a member of the `ResourceType` union
(lowercase plural, e.g. `'pods'`) in `src/shared/ipc.ts`. The main process
maps it through static tables in `src/main/k8s/client.ts`: `KIND_TO_PLURAL` and
`RESOURCE_TYPE_TO_KIND` for REST paths and events, plus `switch` cases in
`listResources`/`getResource`/`deleteResource`/`watchPath` that pick the right
typed client method and watch path. The renderer maps it through
`columnsFor`/`statusBadge`/`rowFor` in `ResourceTable.tsx`, a sidebar entry,
and an optional YAML template. Events for any resource are listed with a
server-side field selector on `involvedObject.name/kind` derived from the same
kind map, so no client-side filtering is needed.

**Considered options:**

- OpenAPI/discovery-driven dynamic UI: would auto-support CRDs and new API versions, but makes columns, status badges and templates impossible to curate, and multiplies the testing surface.
- One generic "raw YAML" view for unknown types: less useful for the common types this app targets.

**Consequences:** Adding a resource type is a mechanical, reviewable checklist (union member + client cases + maps + table columns + template), which is exactly what backlog tickets J1-J22 followed. Cluster-scoped kinds are excluded from namespaced REST paths via a small denylist in `resourcePath` and from the namespace filter via `CLUSTER_SCOPED_TYPES` in the renderer. The trade-off: new API groups need a new typed API client in the main process, and CRDs are shown as one generic entry, not typed.

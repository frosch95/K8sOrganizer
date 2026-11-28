# ADR-0007: Create/edit resources via server-side apply, not PUT/POST

Status: accepted

Editing a resource in the YAML editor and creating a new one both go through
server-side apply: a `PATCH` with `Content-Type: application/apply-patch+yaml`,
`fieldManager=k8sorganizer` and `force=true` against the resource's REST path
(`applyYaml` in `src/main/k8s/client.ts`). `managedFields` and
`resourceVersion` are stripped from the document first, because apply rejects
them from a prior GET. Creating uses a separate path (`createYaml`): a GET on
the resource path checks existence first, so a draft for an already-existing
name fails with "already exists" instead of silently patching the live object.

**Considered options:**

- `PUT` with the full object: requires a correct `resourceVersion` and fails on conflicts; no merge semantics for partial edits.
- `POST` for create + `PATCH` merge-patch for edit: two code paths and merge-patch has surprising list semantics; apply gives one uniform mechanism with server-side conflict resolution (`force`).
- Client-side diff + targeted updates: far more code for no user-visible benefit at this scale.

**Consequences:** The REST path must be derived from `apiVersion`/`kind` via the static `KIND_TO_PLURAL` map (see ADR-0009), so every supported kind needs an entry there. Apply sets `managedFields` with our field manager, which makes future diff views and ownership tracking possible.

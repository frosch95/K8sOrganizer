# ADR-0006: Helm support via release secrets (read) and helm CLI (mutations)

Status: accepted

Helm support is split into two paths with deliberately different mechanisms:

- **Read-only** (list releases, manifest, values, history, notes): Helm v3 stores each release as a Secret with label `owner=helm` in the release namespace. The `release` data field is base64(gzip(JSON)) and contains the full release object (info.status, chart metadata, rendered manifest, user-supplied values, revision history). `K8sClientManager`/`HelmManager` reads these through the existing CoreV1Api with `labelSelector=owner=helm`, so no helm binary is needed for browsing.
- **Mutations** (install / upgrade / uninstall): executed by invoking the `helm` CLI from the main process (`child_process.execFile` with `--kube-context` taken from the current kubeconfig, `--wait`, `-o json`). The CLI is the source of truth for anything that changes cluster state.

**Considered options:**

- Use `@helm/...` or a JS helm library for everything: no mature library exists that shells out correctly across platforms with kubeconfig auth; the CLI is the supported interface.
- Read releases only via `helm list -o json`: requires the binary and a subprocess per list; reading the Secrets through the already-open API client is faster and works without helm installed.
- Mutate via raw API calls on the release Secrets: fragile (gzip/base64 encoding, status transitions, hooks); the CLI handles rollback, hooks and atomicity.

**Consequences:** Read-only browsing works even when `helm` is not installed; install/upgrade/uninstall require `helm` on PATH and fail with a clear error otherwise. All helm capability goes through new typed IPC channels in `src/shared/ipc.ts` (per ADR-0001), and the renderer never spawns processes itself.

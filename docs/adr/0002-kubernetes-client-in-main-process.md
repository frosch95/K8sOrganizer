# ADR-0002: @kubernetes/client-node in the main process, not kubectl

Status: accepted

Cluster access uses the official `@kubernetes/client-node` library inside the Electron main process (`K8sClientManager` in `src/main/k8s/client.ts`). The renderer never spawns processes and never parses CLI output.

**Considered options:**

- Shelling out to `kubectl` (`kubectl get pods -o json`): easy to start, but parsing stdout is fragile, watch support means managing long-lived subprocesses, and exec/log streaming through a child process is painful.
- A custom REST client over the Kubernetes API: full control, but re-implements auth (certs, tokens, OIDC, exec plugins), TLS, and watch semantics that the official client already handles.

**Consequences:** The main process holds the kubeconfig and credentials in memory. Watch streams, exec, and log streaming come from the library's typed API. Library upgrades can break call signatures (happened once during setup with the v1 `Watch` API), so upgrades need a typecheck pass.

# ADR-0001: Electron with strict process separation

Status: accepted

k8sorganizer is an Electron app where the renderer runs with `nodeIntegration: false` and `contextIsolation: true`. All Node capabilities — kubeconfig access, cluster API calls, log streaming — live in the main process and reach the renderer exclusively through a typed IPC bridge (`window.k8sorganizer` via `contextBridge`, contract in `src/shared/ipc.ts`).

**Considered options:**

- Renderer with `nodeIntegration: true` (an approach common in early Electron applications): simpler code, but the renderer handles untrusted cluster data (YAML, log output) and a single XSS becomes full filesystem access.
- Web app plus a local backend sidecar: avoids Electron entirely, but doubles the moving parts and complicates packaging for Windows/macOS/Linux.

**Consequences:** Every new cluster capability must be added as an IPC channel in `src/shared/ipc.ts` plus a handler in `src/main/k8s/ipc.ts`. That friction is deliberate: it keeps the attack surface auditable in one file.

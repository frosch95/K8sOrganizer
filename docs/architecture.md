# Architecture

k8sorganizer is an Electron desktop app for administering Kubernetes clusters, with a focused desktop experience.

## Process model

```
┌────────────────────────────┐     typed IPC      ┌──────────────────────────┐
│  Renderer (React 19)       │ ◄────────────────► │  Main process (Node)     │
│  - sidebar, tables, YAML   │  window.k8sorganizer│  - K8sClientManager     │──► Kubernetes API
│  - update dialog           │                    │  - kubeconfig, watches   │
│  - TanStack Query + Zustand│                    │  - log/exec streams      │
└────────────────────────────┘                    │  - release updater       │──► GitHub Releases
        ▲                                         └──────────────────────────┘
        │ contextBridge (preload)
   contextIsolation: true, nodeIntegration: false
```

Security boundary: the renderer has no Node access. Every cluster operation is a channel declared in `src/shared/ipc.ts`, implemented in `src/main/k8s/ipc.ts`, and exposed via `contextBridge` in `src/preload/index.ts`.

## Data flow for live updates

```
Kubernetes API ──watch──► main process ──snapshot──► renderer ──invalidate──► TanStack Query refetch
```

Watch events never mutate UI state directly; they trigger a full re-list (see ADR-0003).

## Application update flow

The update lifecycle is owned by the main process so the renderer never gets
filesystem, installer, or process-control access:

```
GitHub release metadata
        │
        ▼
src/main/updater.ts ──update status──► preload ──► React update dialog
        ▲                                               │
        └──────── check / download / install ◄──────────┘
```

In packaged builds, `electron-updater` checks for a release ten seconds after
startup. The renderer can also request a manual check through the Help menu.
Downloads are deliberately not automatic: the app publishes `available`,
`downloading`, `downloaded`, `not-available`, and `error` states to the renderer.
After confirmation, `quitAndInstall` closes the current process, installs the
new version, and restarts the application. Development builds report an
unavailable-updates error instead of contacting GitHub.

All updater actions and events use the shared IPC contract in
`src/shared/ipc.ts`. `src/preload/index.ts` is the only renderer-facing API
surface.

## Layers

| Layer           | Path                | Responsibility                                                      |
| --------------- | ------------------- | ------------------------------------------------------------------- |
| Shared contract | `src/shared/ipc.ts` | IPC channel names, payload types                                    |
| Main            | `src/main/`         | Window lifecycle, `K8sClientManager`, IPC handlers, release updates |
| Preload         | `src/preload/`      | `contextBridge` API surface                                         |
| Renderer        | `src/renderer/`     | React UI, queries, UI store                                         |

## Decisions

Architecture decisions with trade-offs are recorded as ADRs in [docs/adr/](./adr/). The domain glossary lives in [CONTEXT.md](../CONTEXT.md).

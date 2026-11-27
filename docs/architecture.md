# Architecture

k8sorganizer is an Electron desktop app for administering Kubernetes clusters, with a focused desktop experience.

## Process model

```
┌────────────────────────────┐     typed IPC      ┌──────────────────────────┐
│  Renderer (React 19)       │ ◄────────────────► │  Main process (Node)     │
│  - sidebar, tables, YAML   │  window.k8sorganizer│  - K8sClientManager     │──► Kubernetes API
│  - TanStack Query + Zustand│                    │  - kubeconfig, watches  │
└────────────────────────────┘                    │  - log/exec streams      │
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

## Layers

| Layer           | Path                | Responsibility                                     |
| --------------- | ------------------- | -------------------------------------------------- |
| Shared contract | `src/shared/ipc.ts` | IPC channel names, payload types                   |
| Main            | `src/main/`         | Window lifecycle, `K8sClientManager`, IPC handlers |
| Preload         | `src/preload/`      | `contextBridge` API surface                        |
| Renderer        | `src/renderer/`     | React UI, queries, UI store                        |

## Decisions

Architecture decisions with trade-offs are recorded as ADRs in [docs/adr/](./adr/). The domain glossary lives in [CONTEXT.md](../CONTEXT.md).

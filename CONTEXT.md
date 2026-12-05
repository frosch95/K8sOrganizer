# k8sorganizer — Domain Context

Glossary of canonical terms used across the codebase. No implementation details here — this is vocabulary only.

## Core concepts

- **Cluster** — a Kubernetes API endpoint reachable through a kubeconfig entry. Identified by a context name.
- **Context** — a kubeconfig entry combining a cluster, a user (credentials), and a default namespace. Listed in the sidebar under "Clusters".
- **Connection** — the currently active session with one cluster. Exactly one at a time in the MVP. Represented by `ConnectionInfo`.
- **Resource** — any Kubernetes API object (Pod, Deployment, Service, ConfigMap, Secret, Node, Namespace, PVC). The generic unit the browser works with.
- **ResourceType** — the lowercase plural API name of a resource (`pods`, `deployments`, ...), used as the stable identifier in IPC and queries.
- **Watch** — a server-side Kubernetes watch stream. On any change event the app re-lists the full set and pushes a snapshot to the renderer, which invalidates its query cache.
- **Snapshot** — the full item list for one `ResourceType` (+ optional namespace) pushed after each watch event.
- **Release** — a packaged application version published on GitHub with installers and update metadata.
- **Application update** — the lifecycle that checks for a newer Release, downloads it, installs it, and restarts the application. It is separate from a Kubernetes Watch or live cluster update.

## Application layers

- **Main process** — Electron's Node side. Owns the kubeconfig, the cluster connection, release updater, and all `@kubernetes/client-node` calls. Never exposes Node to the renderer.
- **Preload** — the only bridge. Exposes the typed `window.k8sorganizer` API via `contextBridge`.
- **Renderer** — the React UI. Talks to the cluster exclusively through `window.k8sorganizer`.
- **IPC channel** — a named, typed message route between renderer and main (see `src/shared/ipc.ts`).

## UI terms

- **Sidebar** — left panel with cluster contexts and the resource-type navigation.
- **Resource table** — the central list view of one resource type.
- **Resource detail** — the right-hand panel showing the selected resource's full YAML plus actions (delete).
- **Update dialog** — the application-level dialog that reports release availability, download progress, and the install-and-restart action.

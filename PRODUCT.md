# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Both application developers and platform/SRE engineers use k8sorganizer equally. Developers inspect cluster state while building features; SREs administer production clusters as part of their core job. The UI must serve both without favoring one workflow.

## Product Purpose

k8sorganizer is a desktop IDE for administering Kubernetes resources. It makes cluster state scannable and actionable through a live-updating visual interface — resource browsing, YAML inspection, logs, events, and Helm releases — replacing the need to memorize and chain kubectl commands. Success means a user can understand and act on their cluster faster than with CLI-only tooling.

## Positioning

A leaner, faster, and more focused desktop application for Kubernetes administration. Unlike broad, extension-heavy tools, k8sorganizer stays narrow: direct cluster access through a typed IPC boundary, real-time watch streams, and a focused set of administration views without plugin overhead.

## Operating Context

- Runs as a native desktop application (Electron) on Windows, macOS, and Linux.
- Users connect to one cluster at a time via kubeconfig contexts.
- Typical workflows: browse resources by type and namespace, inspect YAML, view logs and events, manage Helm releases, edit and apply manifests, and install application updates.
- Security model is a hard constraint: the renderer has `nodeIntegration: false` and `contextIsolation: true`; all cluster access goes through the typed `window.k8sorganizer` IPC API.

## Capabilities and Constraints

- **Resource browser** — list and watch Pods, Deployments, Services, ConfigMaps, Secrets, Nodes, Namespaces, PVCs, and more via `@kubernetes/client-node`.
- **Live updates** — server-side Kubernetes watch streams push snapshots to the renderer, which invalidates TanStack Query caches.
- **YAML detail & editor** — full manifest view with edit/apply and a Monaco-based YAML editor.
- **Logs & events** — streaming log viewer (xterm.js) and event list per resource.
- **Helm** — list, inspect, and install Helm releases.
- **Command palette** — keyboard-driven navigation and actions (cmdk).
- **Application updates** — packaged builds check GitHub releases, show download progress, and can install and restart from an in-app dialog.
- **Constraint: security boundary** — no Node.js in the renderer; all cluster operations are typed IPC channels declared in `src/shared/ipc.ts`.
- **Constraint: single connection** — exactly one active cluster connection at a time in the MVP.

## Brand Commitments

- Name: **k8sorganizer**.
- Uses a familiar Kubernetes desktop pattern (sidebar + resource table + detail panel).

## Evidence on Hand

- [README.md](README.md) — stack, project layout, dev commands, security model.
- [CONTEXT.md](CONTEXT.md) — domain glossary (Cluster, Context, Connection, Resource, Watch, Snapshot).
- [docs/architecture.md](docs/architecture.md) — process model, data flow, layer responsibilities.
- [docs/adr/](docs/adr/) — architecture decision records.
- No user-facing testimonials, case studies, or press exist; future work must not fabricate them.

## Product Principles

1. **Safety over speed** — the typed IPC boundary and context isolation are non-negotiable; every cluster operation is auditable.
2. **Live truth** — the UI reflects real cluster state via watch streams, not stale snapshots the user must manually refresh.
3. **Scannable at a glance** — the resource table and sidebar make cluster health and state readable without drilling into YAML.
4. **Lean by default** — stay focused on core administration; resist feature creep that would make it unnecessarily broad.

## Accessibility & Inclusion

No product-specific accessibility requirement has been established yet. Standard desktop-app accessibility (keyboard navigation, screen reader labels, sufficient contrast) is expected as a baseline.

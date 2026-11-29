# Backlog

Ideas agreed for later discussion, in rough priority order.

## Helm support — DONE

Implemented: releases read from `owner=helm` secrets via the API (no helm
binary needed for browsing), live updates via a secret watch, detail tabs
(manifest/values/history/notes), and install/upgrade/uninstall through the
helm CLI in the main process. Decisions in `docs/adr/0006-helm-support.md`.

## A2 — Editable YAML editor with Apply — DONE

Implemented: edit toggle in the detail panel, Ctrl+S applies via server-side
apply (`application/apply-patch+yaml`, fieldManager=k8sorganizer) in the main
process, Revert button, inline apply errors. Possible follow-up: diff view
before applying.

## B — Command palette (Ctrl+K)

cmdk-based `Command` component already exists in `components/ui/`. Build the
palette: jump to resource, switch cluster, switch resource type, theme
toggle, future actions. Global hotkey, fuzzy search.

## C — Search & filter bar above the resource table — DONE

Implemented: filter row under the table header with a name search input
(case-insensitive substring, clear button) and a namespace dropdown
("All namespaces" + names from `listNamespaces`, hidden for cluster-scoped
types). Filtering is client-side over the watched snapshot
(`src/renderer/src/lib/filter.ts`, covered by unit tests); filters reset when
the resource type changes; the item count shows "X of Y" while filtering.
Not done (optional part of the ticket): status/label filters.

## C2 — Multiselect namespace filter — DONE

The namespace dropdown is now a Radix `DropdownMenu` with checkbox items
(multiple namespaces selectable, menu stays open while toggling). The trigger
button shows "All namespaces", the single name, or "N namespaces". State is a
`string[]` in `ResourceTable`, filtering via `filterResources(items, search,
namespaces)`.

## D — Multiple resources at once — DONE

Implemented as tabs in the detail panel: clicking a table row opens the
resource in a tab (or activates it if already open, max 10 tabs, oldest is
dropped), each tab has a close button, the active tab's row is highlighted in
the table, and deleting a resource closes its tab. Tabs reset when the
resource type changes. Not done: split view for side-by-side comparison
(possible follow-up).

## E — Icon-only editor actions with tooltips — DONE

The action buttons above the YAML editor (Edit/Apply/Revert/Delete) are now
icon-only (`size="icon"`) with an explanatory tooltip on hover, via a shared
`ActionButton` helper and a `TooltipProvider` mounted in the app root. They no
longer overflow when the detail panel is narrow.

## B — Command palette (Ctrl+K) — DONE

Implemented: global Ctrl+K/Cmd+K opens a cmdk palette in a Radix dialog with
fuzzy search over resource types (navigate), kubeconfig contexts (connect)
and theme toggle.

## F — Create new resources with a YAML template — DONE

Implemented: a "New <type>" action (plus-button in the table header and a
command-palette entry) opens the detail editor in edit mode pre-filled with a
per-type YAML template (`src/renderer/src/lib/templates.ts`, unit-tested).
Apply (Ctrl+S) creates the resource via the existing server-side apply; on
success the draft is closed and the new resource is opened in a tab. Nodes are
excluded (not creatable via apply).

Follow-up (done): create vs. edit are now distinguished — drafts go through a
new `k8s:create-yaml` IPC that checks existence first (GET on the resource
path) and fails with "already exists" instead of patching the existing
resource; editing an existing resource keeps using `k8s:apply-yaml`.

## I — Events of the selected resource — DONE

Implemented: the "Events" tab in the detail panel lists core/v1 Events for the
active resource (new `k8s:list-events` IPC, API-side field selector on
`involvedObject.name/kind`, newest first) with type/reason/count/time, plus a
10s poll and watch-driven invalidation.

## H — Pod log viewer — DONE

Implemented: xterm-based log stream in the "Logs" tab of the detail panel
(`LogViewer.tsx`), with container selector, follow/pause auto-scroll, clear
and live/ended/error status. Main process tracks log streams by streamId
(`startLogs`/`stopLogs`), chunks carry the streamId, `LogsEnded` fires when
the stream closes, and all streams are stopped on disconnect.

## G — Live status & delete handling — DONE

- Status badge column for every resource type (deployments Ready/Progressing/
  Unavailable, services Active, PVCs Bound/Pending, pods/nodes/namespaces as
  before)
- Delete now closes the editor tab and invalidates the table/detail queries
  immediately (no waiting for the watch); delete errors are shown inline
- deleteResource supports namespaces, PVCs and nodes (previously only
  pods/services/configmaps/secrets/deployments)
- The watch payload's fresh snapshot is used to close tabs whose resource no
  longer exists in the cluster, so external changes (kubectl delete/scale)
  are reflected in table and editor right away

## More resource types — each resource is its own ticket

Scope per ticket (same pattern for every entry): add the type to the
`ResourceType` union in `src/shared/ipc.ts`, a sidebar entry in `Sidebar.tsx`,
the `listResources`/`getResource`/`deleteResource`/`watchPath` cases plus
`KIND_TO_PLURAL`/`RESOURCE_TYPE_TO_KIND` in `src/main/k8s/client.ts` (needs the
API group path, e.g. `/apis/apps/v1/...`), columns/`statusBadge`/`rowFor` in
`ResourceTable.tsx`, and a YAML template in `lib/templates.ts` (unless the type
is not creatable via apply). Verify with the usual ritual (lint, typecheck,
tests, build) against the test cluster.

Workloads:

- J1 — ReplicaSets (`apps/v1`) — DONE
- J2 — DaemonSets (`apps/v1`) — DONE
- J3 — StatefulSets (`apps/v1`) — DONE
- J4 — Jobs (`batch/v1`) — DONE
- J5 — CronJobs (`batch/v1`) — DONE
- J6 — ReplicationControllers (`core/v1`) — DONE

Network:

- J7 — Ingresses (`networking.k8s.io/v1`) — DONE
- J8 — NetworkPolicies (`networking.k8s.io/v1`) — DONE
- J9 — Endpoints (`core/v1`) — DONE

Config & storage:

- J10 — ServiceAccounts (`core/v1`) — DONE
- J11 — PersistentVolumes (`core/v1`) — DONE
- J12 — StorageClasses (`storage.k8s.io/v1`) — DONE
- J13 — ResourceQuotas (`core/v1`) — DONE
- J14 — LimitRanges (`core/v1`) — DONE

RBAC:

- J15 — Roles (`rbac.authorization.k8s.io/v1`) — DONE
- J16 — RoleBindings (`rbac.authorization.k8s.io/v1`) — DONE
- J17 — ClusterRoles (`rbac.authorization.k8s.io/v1`) — DONE
- J18 — ClusterRoleBindings (`rbac.authorization.k8s.io/v1`) — DONE

Autoscaling & policy:

- J19 — HorizontalPodAutoscalers (`autoscaling/v2`) — DONE
- J20 — PodDisruptionBudgets (`policy/v1`) — DONE

Cluster / API:

- J21 — CustomResourceDefinitions (`apiextensions.k8s.io/v1`) — DONE
- J22 — CertificateSigningRequests (`certificates.k8s.io/v1`) — DONE

## UI/UX polish — from the UI review (2026-11-28)

Source: full code/UI/UX analysis plus web research on 2025/2026 standards
(8px grid with 4px half-steps inside small components, WCAG AA contrast per
theme, one accent color + semantic status colors, dense-but-consistent
spacing for power-user tools). In rough priority order.

- U1 — DONE — Light-theme badge text below WCAG AA. `ok`/`warn`/`error` on the panel
  background measure only 3.0–3.4:1 in the light theme (AA requires 4.5:1).
  Darken the status colors in the `.light` block of `style.css` (or raise the
  badge background opacity from `/15` to `/20`) and re-check both themes.
  Files: `src/renderer/src/style.css`, `components/ui/badge.tsx`.
- U2 — DONE — More space where it helps most: EmptyState `p-8 gap-2` → `p-12 gap-3`
  with icon `h-8` → `h-10`; Overview sections `p-3` → `p-4`, entries `py-2` →
  `py-2.5`, label column `w-36` → `w-40`. Files: `components/ui/empty-state.tsx`,
  `components/ResourceDetail.tsx`.
- U3 — DONE — Table row height: cells `py-1.5` → `py-2` (header stays `py-2`) for
  calmer rows and larger click targets. File: `components/ui/table.tsx`.
- U4 — DONE — Remove the double border in the detail panel (wrapper `border-b` plus
  `TabsList` `border-b`) and unify the header padding to `px-4 py-2.5`.
  Files: `components/ResourceDetail.tsx`, `components/ui/tabs.tsx`.
- U5 — DONE — Separate `info` from `accent` (both are the same blue today) with a
  distinct hue (e.g. sky/cyan), and lighten `accent` on `bg-active` in the
  dark theme (currently 4.6:1, borderline). File: `src/renderer/src/style.css`.
- U6 — DONE — Replace magic numbers with consistent values/tokens: `ml-[13px]` in the
  Sidebar, `w-56` search input, `max-w-32` tab labels, `max-w-40` namespace
  trigger. Files: `components/Sidebar.tsx`, `components/ResourceTable.tsx`.
- U7 — DONE — Enforce the 4px spacing scale everywhere: inline gaps `gap-1.5`,
  component gaps `gap-2`, group gaps `gap-3`/`gap-4`, vertical section spacing
  `mt-4`/`mt-6`; align Sidebar group spacing and the filter bar to it.
  Files: all renderer components.
- U8 — DONE — Separate the row states in the resource table: hover only `bg-hover`,
  active tab `bg-active` + accent bar, keyboard cursor outline only (today
  cursor and active styling mix). File: `components/ResourceTable.tsx`.
- U9 — DONE — Foldable custom-resource apiVersion subgroups and helm group in the
  sidebar (click/Enter/ArrowLeft/ArrowRight, same as built-in groups). Nav logic
  extracted to `lib/nav.ts` with unit tests; files: `components/Sidebar.tsx`,
  `lib/nav.ts`, `lib/nav.test.ts`.
- U10 — DONE — One button grammar: `secondary` is the default action surface,
  `primary` the single accent CTA, `danger` destructive, and `ghost` only for
  navigation/chrome/in-field controls. Every stand-alone action (including the
  table/Helm "+" buttons, namespace filter, data-editor and log-toolbar
  actions) now uses the shared `Button`; ad-hoc `<button>` styles and the
  `outline` variant were removed. Files: `components/ui/button.tsx`,
  `style.css`, `components/*.tsx`.

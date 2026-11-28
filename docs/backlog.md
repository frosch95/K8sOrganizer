# Backlog

Ideas agreed for later discussion, in rough priority order.

## A2 — Editable YAML editor with Apply — DONE

Implemented: edit toggle in the detail panel, Ctrl+S applies via server-side
apply (`application/apply-patch+yaml`, fieldManager=k8sorganizer) in the main
process, Revert button, inline apply errors. Possible follow-up: diff view
before applying.

## B — Command palette (Ctrl+K)

cmdk-based `Command` component already exists in `components/ui/`. Build the
palette: jump to resource, switch cluster, switch resource type, theme
toggle, future actions. Global hotkey, fuzzy search.

## C — Search & filter bar above the resource table

Search input (name substring), namespace dropdown, optional status/label
filters. Uses the `Input` component; client-side filtering of the watched
snapshot.

## D — Multiple resources at once

Tabs in the detail panel and/or split view, so several resources can be
compared side by side.

## E — Icon-only editor actions with tooltips

The action buttons above the YAML editor (Edit/Apply/Revert/Delete) overflow
when the detail panel is narrow. Switch them to icon-only buttons and show an
explanatory tooltip on hover (Tooltip component already exists in
`components/ui/`).

## B — Command palette (Ctrl+K) — DONE
Implemented: global Ctrl+K/Cmd+K opens a cmdk palette in a Radix dialog with
fuzzy search over resource types (navigate), kubeconfig contexts (connect)
and theme toggle.

## F — Create new resources with a YAML template
A "New <type>" action (button/palette command) opens the detail editor in edit
mode pre-filled with a minimal YAML template matching the selected resource
type (apiVersion/kind/metadata.name + sensible spec skeleton). Apply via the
existing server-side apply creates the resource in the cluster.

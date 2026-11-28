# Backlog

Ideas agreed for later discussion, in rough priority order.

## A2 — Editable YAML editor with Apply

Monaco read-only viewer exists (spec: `superpowers/specs/2026-11-27-monaco-yaml-viewer-design.md`).
Next: edit mode toggle in the detail panel, Ctrl+S applies via the (currently
placeholder) `ApplyYaml` IPC channel in the main process, Revert button,
optionally a diff view before applying.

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

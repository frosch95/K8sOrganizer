# UI Polish Design — k8sorganizer MVP

Date: 2026-11-27
Status: approved by user (approach 1, sections 1-4 confirmed)

Goal: modernize the MVP UI with a Linear-inspired visual system, dark + light
themes, and a reusable component library (shadcn/ui style, copied into the
repo). Reference projects: Linear (calm, whitespace, restrained accent),
VS Code (IDE familiarity), Raycast (density) — Linear direction chosen.

## 1. Design token system & theming

- All tokens as CSS variables via Tailwind v4 `@theme` in `src/renderer/src/style.css`,
  with a `.light` override on `:root`.
- Theme switch toggles `.light` on `<html>`, persisted in `localStorage`
  (`k8sorganizer-theme`), default = `prefers-color-scheme`.
- No flash of wrong theme: tiny inline script in `index.html` sets the class
  before React mounts.

Palette:

| Token              | Dark      | Light     |
| ------------------ | --------- | --------- |
| `--bg-app`         | `#0e0f13` | `#fafafa` |
| `--bg-panel`       | `#14161c` | `#ffffff` |
| `--bg-hover`       | `#1c1f27` | `#f0f0f2` |
| `--border`         | `#262a33` | `#e4e4e8` |
| `--text-primary`   | `#e8eaee` | `#1a1c20` |
| `--text-secondary` | `#9aa0ab` | `#6b7078` |
| `--accent`         | `#5b8def` | `#3b6fd4` |

Semantic status colors (only place with more color): ok `#3fb27f`,
warn `#e0a83c`, error `#e5534b`, info `#5b8def` — used as badges.

Typography: system font stack, base 13px, `tabular-nums` in tables.
Spacing: 4px grid. Radii: 6px panels/inputs, pill badges.

## 2. Component library (`src/renderer/src/components/ui/*`)

shadcn/ui style: `clsx` + `tailwind-merge` + `class-variance-authority`,
`lucide-react` icons, Radix primitives for a11y.

Components: Badge, Button (primary/ghost/danger + icon slot), Input/Search,
Table (sticky header), Tabs, Command (palette), Dialog, Separator, Tooltip,
ScrollArea, plus own EmptyState. All themed via tokens from section 1.

## 3. Screen restyle

Three-column layout kept (sidebar 240px fixed, table flex-1, detail 420px
resizable) plus a new bottom status bar (connection, cluster, server
version, context).

- Sidebar: wordmark, cluster list with status dot + current badge, grouped
  icon navigation, active item with accent background.
- Table: shadcn Table, sortable sticky header, status as colored Badge,
  hover highlight, row click opens detail, EmptyState for empty clusters.
- Detail panel: Tabs (YAML active; Logs/Events placeholders), YAML with
  line numbers, delete behind confirmation Dialog.

## 4. Implementation order & verification

1. Token system + light theme + theme switch (immediately visible)
2. Component library
3. Sidebar + status bar restyle
4. Table restyle (badges, hover, EmptyState) + detail panel (tabs, dialog)

Each step: biome check, typecheck, vitest, build must pass; manual visual
check in both themes.

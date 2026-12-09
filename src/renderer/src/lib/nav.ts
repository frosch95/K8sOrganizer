import type { ResourceType } from '@shared/ipc'

import type { CrdEntry } from '../lib/crds'

/** Static resource group as rendered in the sidebar (the icon is render-only). */
export interface NavGroup {
  label: string
  types: { type: ResourceType; label: string }[]
}

export type NavEntry =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'crGroup'; key: string; label: string }
  | { kind: 'helmGroup'; key: string; label: string }
  | { kind: 'type'; key: string; type: ResourceType }
  | { kind: 'cr'; key: string; crd: CrdEntry }
  | { kind: 'helm'; key: string }
  | { kind: 'analysis'; key: string }

/** Collapse-state key in the sidebar's `collapsed` map, or null for leaf entries. */
export function collapseKeyFor(entry: NavEntry): string | null {
  if (entry.kind === 'group') return entry.label
  if (entry.kind === 'crGroup') return `cr:${entry.label}`
  if (entry.kind === 'helmGroup') return 'helm'
  return null
}

/**
 * Whether a foldable section is collapsed. CR apiVersion subgroups start
 * collapsed by default (there can be many of them); everything else starts
 * expanded. An explicit entry in the map always wins.
 */
export function isCollapsed(collapsed: Record<string, boolean>, key: string): boolean {
  return collapsed[key] ?? key.startsWith('cr:')
}

/**
 * Flat list of visible nav entries in render order (groups, helm, CR
 * subgroups), used for arrow-key navigation with a moving cursor. Collapsed
 * groups contribute only their header entry, not their children.
 */
export function buildNavEntries(
  groups: NavGroup[],
  collapsed: Record<string, boolean>,
  crByApiVersion: [string, CrdEntry[]][],
): NavEntry[] {
  const entries: NavEntry[] = []
  for (const group of groups) {
    entries.push({ kind: 'group', key: `group:${group.label}`, label: group.label })
    if (!isCollapsed(collapsed, group.label)) {
      for (const t of group.types)
        entries.push({ kind: 'type', key: `type:${t.type}`, type: t.type })
    }
  }
  entries.push({ kind: 'helmGroup', key: 'helmGroup:helm', label: 'Helm' })
  if (!isCollapsed(collapsed, 'helm')) entries.push({ kind: 'helm', key: 'helm' })
  for (const [apiVersion, crds] of crByApiVersion) {
    entries.push({ kind: 'crGroup', key: `crGroup:${apiVersion}`, label: apiVersion })
    if (!isCollapsed(collapsed, `cr:${apiVersion}`)) {
      for (const crd of crds) entries.push({ kind: 'cr', key: crd.key, crd })
    }
  }
  // Maintenance entries (analysis, ...) stand below the resources and CRDs;
  // their section header is static (not collapsible), so only the leaf is
  // part of the keyboard-navigable entries.
  entries.push({ kind: 'analysis', key: 'analysis' })
  return entries
}

import type { ResourceType } from '@shared/ipc'

import {
  Archive,
  ArrowLeftRight,
  BadgeCheck,
  Box,
  Boxes,
  Briefcase,
  Clock,
  Copy,
  Cpu,
  Database,
  Disc,
  FileText,
  Folder,
  Globe,
  KeyRound,
  Layers,
  Link,
  Link2,
  Lock,
  type LucideIcon,
  Plug,
  Puzzle,
  RefreshCw,
  Rocket,
  Ruler,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  UserRound,
} from 'lucide-react'

/**
 * Small per-resource-type glyph used in the sidebar nav rows. Muted by default
 * so the label stays the primary signal; the active row tints it via CSS.
 */
const TYPE_ICONS: Record<string, LucideIcon> = {
  pods: Box,
  deployments: Rocket,
  replicasets: Copy,
  daemonsets: Disc,
  statefulsets: Layers,
  jobs: Briefcase,
  cronjobs: Clock,
  replicationcontrollers: RefreshCw,
  services: Globe,
  ingresses: ArrowLeftRight,
  networkpolicies: Lock,
  endpoints: Plug,
  configmaps: FileText,
  secrets: KeyRound,
  serviceaccounts: UserRound,
  resourcequotas: Ruler,
  limitranges: SlidersHorizontal,
  storageclasses: Archive,
  persistentvolumeclaims: Database,
  persistentvolumes: Boxes,
  nodes: Cpu,
  namespaces: Folder,
  certificatesigningrequests: BadgeCheck,
  customresourcedefinitions: Puzzle,
  roles: ShieldCheck,
  rolebindings: Link,
  clusterroles: ShieldCheck,
  clusterrolebindings: Link2,
  horizontalpodautoscalers: TrendingUp,
  poddisruptionbudgets: Link2,
}

/** Icon for a resource type; custom resources (cr:…) and unknown types get Puzzle. */
export function iconForResourceType(type: string): LucideIcon {
  if (type.startsWith('cr:')) return Puzzle
  return TYPE_ICONS[type as ResourceType] ?? Box
}

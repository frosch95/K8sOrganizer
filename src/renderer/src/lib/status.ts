/** Shared status badge logic for the resource table and the overview tab. */

export interface K8sObject {
  metadata?: {
    name?: string
    namespace?: string
    creationTimestamp?: string
    labels?: Record<string, string>
    annotations?: Record<string, string>
  }
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
}

export type BadgeVariant = 'ok' | 'warn' | 'error' | 'info' | 'neutral'

export function statusBadge(
  resourceType: string,
  item: K8sObject,
): { variant: BadgeVariant; label: string } {
  if (resourceType === 'pods') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Running') return { variant: 'ok', label: phase }
    if (phase === 'Pending') return { variant: 'warn', label: phase }
    if (phase === 'Failed') return { variant: 'error', label: phase }
    return { variant: 'info', label: phase }
  }
  if (
    resourceType === 'deployments' ||
    resourceType === 'replicasets' ||
    resourceType === 'statefulsets' ||
    resourceType === 'replicationcontrollers'
  ) {
    const s = item.status ?? {}
    const ready = Number(s.readyReplicas ?? 0)
    const replicas = Number(s.replicas ?? 0)
    if (replicas > 0 && ready === replicas) return { variant: 'ok', label: 'Ready' }
    return { variant: 'warn', label: ready > 0 ? 'Progressing' : 'Unavailable' }
  }
  if (resourceType === 'daemonsets') {
    const s = item.status ?? {}
    const ready = Number(s.numberReady ?? 0)
    const desired = Number(s.desiredNumberScheduled ?? 0)
    if (desired > 0 && ready === desired) return { variant: 'ok', label: 'Ready' }
    return { variant: 'warn', label: ready > 0 ? 'Progressing' : 'Unavailable' }
  }
  if (resourceType === 'jobs') {
    const conditions =
      (item.status as { conditions?: { type: string; status: string }[] } | undefined)
        ?.conditions ?? []
    if (conditions.some((c) => c.type === 'Complete' && c.status === 'True')) {
      return { variant: 'ok', label: 'Complete' }
    }
    if (conditions.some((c) => c.type === 'Failed' && c.status === 'True')) {
      return { variant: 'error', label: 'Failed' }
    }
    const active = Number((item.status as { active?: number } | undefined)?.active ?? 0)
    if (active > 0) return { variant: 'info', label: 'Active' }
    return { variant: 'warn', label: 'Pending' }
  }
  if (resourceType === 'services') {
    return { variant: 'ok', label: 'Active' }
  }
  if (resourceType === 'persistentvolumeclaims') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Bound') return { variant: 'ok', label: phase }
    if (phase === 'Pending') return { variant: 'warn', label: phase }
    return { variant: 'info', label: phase }
  }
  if (resourceType === 'nodes') {
    const ready = (
      item.status as { conditions?: { type: string; status: string }[] } | undefined
    )?.conditions?.find((c) => c.type === 'Ready')
    return ready?.status === 'True'
      ? { variant: 'ok', label: 'Ready' }
      : { variant: 'error', label: 'NotReady' }
  }
  if (resourceType === 'persistentvolumes') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Bound') return { variant: 'ok', label: phase }
    if (phase === 'Available') return { variant: 'info', label: phase }
    if (phase === 'Failed') return { variant: 'error', label: phase }
    return { variant: 'warn', label: phase }
  }
  if (resourceType === 'certificatesigningrequests') {
    const conditions =
      (item.status as { conditions?: { type: string; status: string }[] } | undefined)
        ?.conditions ?? []
    if (conditions.some((c) => c.type === 'Approved' && c.status === 'True')) {
      return { variant: 'ok', label: 'Approved' }
    }
    if (conditions.some((c) => c.type === 'Denied' && c.status === 'True')) {
      return { variant: 'error', label: 'Denied' }
    }
    return { variant: 'warn', label: 'Pending' }
  }
  if (resourceType === 'namespaces') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    return phase === 'Active' ? { variant: 'ok', label: phase } : { variant: 'warn', label: phase }
  }
  return { variant: 'neutral', label: '—' }
}

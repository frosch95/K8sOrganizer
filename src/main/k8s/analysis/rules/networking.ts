import type { AnalysisFinding } from '@shared/ipc'

import {
  asObject,
  conditionOf,
  isActivePod,
  labelSelectorCovers,
  metaOf,
  ref,
  restrictsIngress,
  SYSTEM_NAMESPACES,
  selectorMatches,
  specOf,
  statusOf,
} from '../helpers'

/**
 * Services whose selector matches no pod in the same namespace, or whose
 * matching pods are all not ready (the Service has no ready endpoints).
 * Services without a selector (manual Endpoints, ExternalName) are not flagged.
 */
export function servicesWithoutPods(services: unknown[], pods: unknown[]): AnalysisFinding[] {
  const podsByNamespace = new Map<string, { labels: Record<string, string>; ready: boolean }[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push({ labels: meta.labels, ready: conditionOf(pod, 'Ready')?.status === 'True' })
    podsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(service)
    if (meta.type === 'ExternalName') continue
    const selector = spec.selector
    if (!selector || typeof selector !== 'object' || Object.keys(selector).length === 0) continue
    const matching = (podsByNamespace.get(meta.namespace) ?? []).filter((p) =>
      selectorMatches(p.labels, selector),
    )
    let message: string | undefined
    if (matching.length === 0) {
      message = `Selector matches no pod: ${Object.entries(selector as Record<string, string>)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}`
    } else if (!matching.some((p) => p.ready)) {
      message = `Selector matches ${matching.length} ${matching.length === 1 ? 'pod' : 'pods'}, none ready — no ready endpoints`
    }
    if (message) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message,
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

/**
 * Services with named targetPorts that do not resolve on every selected pod.
 * Numeric targetPorts are intentionally not checked because container port
 * declarations are optional. Services without matching pods are skipped.
 */
export function serviceTargetPortMismatch(services: unknown[], pods: unknown[]): AnalysisFinding[] {
  const podsByNamespace = new Map<string, { labels: Record<string, string>; pod: unknown }[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push({ labels: meta.labels, pod })
    podsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace || meta.type === 'ExternalName') continue
    const spec = specOf(service)
    const selector = spec.selector
    if (!selector || typeof selector !== 'object' || Object.keys(selector).length === 0) continue
    const candidates = (podsByNamespace.get(meta.namespace) ?? []).filter((p) =>
      selectorMatches(p.labels, selector),
    )
    if (candidates.length === 0) continue
    const namedPortsByPod = candidates.map(({ pod }) => {
      const names = new Set<string>()
      const containers = specOf(pod).containers
      for (const container of Array.isArray(containers) ? containers.map(asObject) : []) {
        const ports = Array.isArray(container.ports) ? container.ports : []
        for (const port of ports) {
          const po = asObject(port)
          if (typeof po.name !== 'string' || !po.name) continue
          const protocol = typeof po.protocol === 'string' ? po.protocol : 'TCP'
          names.add(`${protocol}/${po.name}`)
        }
      }
      return names
    })
    const bad: string[] = []
    const ports = Array.isArray(spec.ports) ? spec.ports : []
    for (const p of ports) {
      const po = asObject(p)
      const target = po.targetPort === undefined ? po.port : po.targetPort
      const protocol = typeof po.protocol === 'string' ? po.protocol : 'TCP'
      if (
        typeof target === 'string' &&
        namedPortsByPod.some((names) => !names.has(`${protocol}/${target}`))
      ) {
        bad.push(`port ${po.port} -> targetPort "${target}" (not resolved by every selected pod)`)
      }
    }
    if (bad.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: bad.join('; '),
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

/**
 * Services of type LoadBalancer that have no external IP or hostname yet —
 * the cloud/load-balancer controller did not (or cannot) provision them.
 */
export function loadBalancersWithoutAddress(services: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    if (specOf(service).type !== 'LoadBalancer') continue
    const ingress = asObject(statusOf(service).loadBalancer).ingress
    const entries = Array.isArray(ingress) ? ingress.map(asObject) : []
    if (!entries.some((e) => e.ip || e.hostname)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No external IP or hostname assigned (load balancer pending)',
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

/**
 * Ingress backends (rules and defaultBackend) that reference a service which
 * does not exist in the ingress' namespace.
 */
export function ingressesWithoutService(
  ingresses: unknown[],
  services: unknown[],
): AnalysisFinding[] {
  const serviceNames = new Map<string, Set<string>>()
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    const set = serviceNames.get(meta.namespace) ?? new Set<string>()
    set.add(meta.name)
    serviceNames.set(meta.namespace, set)
  }
  const missing = (namespace: string, name: string): string | null =>
    serviceNames.get(namespace)?.has(name) ? null : name

  const findings: AnalysisFinding[] = []
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(ingress)
    const missingServices = new Set<string>()

    const backend = asObject(spec.defaultBackend)
    const defaultSvc = asObject(backend.service)
    if (typeof defaultSvc.name === 'string') {
      const m = missing(meta.namespace, defaultSvc.name)
      if (m) missingServices.add(m)
    }

    const rules = Array.isArray(spec.rules) ? spec.rules : []
    for (const rule of rules) {
      const http = asObject(asObject(rule).http)
      const paths = Array.isArray(http.paths) ? http.paths : []
      for (const p of paths) {
        const svc = asObject(asObject(asObject(p).backend).service)
        if (typeof svc.name === 'string') {
          const m = missing(meta.namespace, svc.name)
          if (m) missingServices.add(m)
        }
      }
    }

    if (missingServices.size > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Backend service(s) not found in namespace ${meta.namespace}: ${[...missingServices].sort().join(', ')}`,
        ref: ref('ingresses', meta),
      })
    }
  }
  return findings
}

/**
 * Ingresses without any spec.tls entry — their routes are served over plain
 * HTTP without a certificate.
 */
export function ingressWithoutTls(ingresses: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const tls = specOf(ingress).tls
    if (!Array.isArray(tls) || tls.length === 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No spec.tls — routes are exposed without TLS certificate',
        ref: ref('ingresses', meta),
      })
    }
  }
  return findings
}

/**
 * Ingresses of the same ingress class that define the same host and path —
 * which backend receives the traffic depends on the controller. One finding
 * per involved Ingress, naming the routes and the other Ingresses.
 */
export function ingressConflicts(ingresses: unknown[]): AnalysisFinding[] {
  const owners = new Map<string, Set<string>>()
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(ingress)
    const ingressClass =
      typeof spec.ingressClassName === 'string'
        ? spec.ingressClassName
        : (meta.annotations['kubernetes.io/ingress.class'] ?? '')
    const rules = Array.isArray(spec.rules) ? spec.rules.map(asObject) : []
    for (const rule of rules) {
      const host = typeof rule.host === 'string' && rule.host ? rule.host : '*'
      const rawPaths = asObject(rule.http).paths
      const paths = Array.isArray(rawPaths) ? rawPaths.map(asObject) : []
      for (const p of paths) {
        const path = typeof p.path === 'string' && p.path ? p.path : '/'
        const key = `${ingressClass}\u0000${host}${path}`
        const set = owners.get(key) ?? new Set<string>()
        set.add(`${meta.namespace}/${meta.name}`)
        owners.set(key, set)
      }
    }
  }
  const conflicts = new Map<string, { routes: string[]; others: Set<string> }>()
  for (const [key, set] of owners) {
    if (set.size < 2) continue
    const route = key.split('\u0000')[1]
    for (const id of set) {
      const entry = conflicts.get(id) ?? { routes: [], others: new Set<string>() }
      entry.routes.push(route)
      for (const other of set) if (other !== id) entry.others.add(other)
      conflicts.set(id, entry)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const [id, { routes, others }] of [...conflicts].sort(([a], [b]) => a.localeCompare(b))) {
    const [namespace, name] = id.split('/')
    findings.push({
      namespace,
      name,
      message: `${routes.join(', ')} also defined in ${[...others].join(', ')}`,
      ref: { resourceType: 'ingresses', namespace, name },
    })
  }
  return findings
}

/**
 * Namespaces (outside the control plane) whose pods accept traffic from
 * anywhere: no NetworkPolicy at all, or pods not selected by any ingress
 * policy. Host-network pods are skipped; NetworkPolicies don't apply to them.
 */
export function namespacesWithoutNetworkPolicy(
  pods: unknown[],
  networkpolicies: unknown[],
): AnalysisFinding[] {
  const podsByNamespace = new Map<string, Record<string, string>[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace || SYSTEM_NAMESPACES.has(meta.namespace)) continue
    if (!isActivePod(pod) || specOf(pod).hostNetwork === true) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push(meta.labels)
    podsByNamespace.set(meta.namespace, list)
  }
  const policiesByNamespace = new Map<string, unknown[]>()
  for (const policy of networkpolicies) {
    const meta = metaOf(policy)
    if (!meta.namespace) continue
    const list = policiesByNamespace.get(meta.namespace) ?? []
    list.push(policy)
    policiesByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const [namespace, podLabels] of [...podsByNamespace].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const policies = policiesByNamespace.get(namespace) ?? []
    let message: string | undefined
    if (policies.length === 0) {
      const n = podLabels.length
      message = `No NetworkPolicy — ${n} ${n === 1 ? 'pod accepts' : 'pods accept'} traffic from anywhere`
    } else {
      const selectors = policies.filter(restrictsIngress).map((p) => specOf(p).podSelector)
      const uncovered = podLabels.filter(
        (labels) => !selectors.some((sel) => labelSelectorCovers(sel, labels)),
      ).length
      if (uncovered > 0) {
        message = `${uncovered} of ${podLabels.length} pods not selected by any ingress NetworkPolicy`
      }
    }
    if (message) {
      findings.push({
        name: namespace,
        message,
        ref: { resourceType: 'namespaces', name: namespace },
      })
    }
  }
  return findings
}

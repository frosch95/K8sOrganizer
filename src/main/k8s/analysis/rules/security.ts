import { X509Certificate } from 'node:crypto'

import type { AnalysisFinding } from '@shared/ipc'

import { allContainersOf, asObject, grantsEverything, metaOf, ref, specOf } from '../helpers'

/** Capabilities that should never be added to a container. */
const DANGEROUS_CAPABILITIES = new Set([
  'ALL',
  'SYS_ADMIN',
  'SYS_PTRACE',
  'SYS_MODULE',
  'NET_ADMIN',
  'NET_RAW',
  'DAC_READ_SEARCH',
  'DAC_OVERRIDE',
  'SETUID',
  'SETGID',
])

/** Seccomp profile types accepted by the Pod Security "restricted" level. */
const RESTRICTED_SECCOMP_TYPES = new Set(['RuntimeDefault', 'Localhost'])

/**
 * Pods with security-relevant spec problems: privileged containers, host
 * network/PID/IPC, runAsNonRoot not enforced, dangerous added capabilities,
 * plus the Pod Security "restricted" requirements of a seccomp profile
 * (RuntimeDefault/Localhost) and dropping all capabilities.
 * One finding per pod, listing the issues.
 */
export function insecurePodSpec(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const issues: string[] = []
    if (spec.hostNetwork === true) issues.push('hostNetwork')
    if (spec.hostPID === true) issues.push('hostPID')
    if (spec.hostIPC === true) issues.push('hostIPC')
    const podSec = asObject(spec.securityContext)
    const podNonRoot = podSec.runAsNonRoot === true
    const containers = allContainersOf(pod)
    let allNonRoot = containers.length > 0
    const podSeccomp = RESTRICTED_SECCOMP_TYPES.has(String(asObject(podSec.seccompProfile).type))
    let allSeccomp = containers.length > 0
    const capsNotDropped: string[] = []
    for (const c of containers) {
      const name = typeof c.name === 'string' ? c.name : 'container'
      const sec = asObject(c.securityContext)
      if (sec.privileged === true) issues.push(`${name}: privileged`)
      if (sec.allowPrivilegeEscalation === true) issues.push(`${name}: allowPrivilegeEscalation`)
      if (sec.runAsNonRoot !== true) allNonRoot = false
      if (!RESTRICTED_SECCOMP_TYPES.has(String(asObject(sec.seccompProfile).type))) {
        allSeccomp = false
      }
      const drop = asObject(sec.capabilities).drop
      if (!Array.isArray(drop) || !drop.includes('ALL')) capsNotDropped.push(name)
      const caps = asObject(asObject(sec.capabilities).add)
      const added = Array.isArray(caps) ? caps : []
      const dangerous = added.filter(
        (cap) => typeof cap === 'string' && DANGEROUS_CAPABILITIES.has(cap),
      )
      if (dangerous.length > 0) issues.push(`${name}: capabilities ${dangerous.join(',')}`)
    }
    if (!podNonRoot && !allNonRoot) issues.push('runAsNonRoot not enforced')
    if (!podSeccomp && !allSeccomp) issues.push('no seccompProfile (RuntimeDefault)')
    if (capsNotDropped.length > 0) {
      issues.push(`capabilities not dropped (drop: [ALL]): ${capsNotDropped.join(', ')}`)
    }
    if (issues.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: issues.join('; '),
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/** Certificates expiring within this window (or already expired) are flagged. */
const TLS_EXPIRY_WARNING_MS = 30 * 24 * 60 * 60 * 1000

/**
 * TLS secrets (kubernetes.io/tls) whose certificate is expired or expires
 * within the warning window. Parses data['tls.crt'] via node:crypto.
 */
export function tlsCertsExpiring(tlsSecrets: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const secret of tlsSecrets) {
    const meta = metaOf(secret)
    if (!meta.name || !meta.namespace) continue
    const data = asObject(asObject(secret).data)
    const crt = typeof data['tls.crt'] === 'string' ? data['tls.crt'] : undefined
    if (!crt) continue
    let validTo: Date | null = null
    try {
      const pem = Buffer.from(crt, 'base64').toString('utf8')
      validTo = new X509Certificate(pem).validToDate
    } catch {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'tls.crt could not be parsed as a certificate',
        ref: ref('secrets', meta),
      })
      continue
    }
    if (Number.isNaN(validTo.getTime())) continue
    const msLeft = validTo.getTime() - now
    if (msLeft <= TLS_EXPIRY_WARNING_MS) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message:
          msLeft <= 0
            ? `Certificate expired on ${validTo.toISOString().slice(0, 10)}`
            : `Certificate expires on ${validTo.toISOString().slice(0, 10)} (in ${Math.ceil(msLeft / 86_400_000)}d)`,
        ref: ref('secrets', meta),
      })
    }
  }
  return findings
}

/**
 * Roles/ClusterRoles with wildcard rules (apiGroups, resources or verbs
 * containing '*') — over-privileged RBAC.
 */
export function rbacWildcard(
  roles: { resourceType: 'roles' | 'clusterroles'; items: unknown[] }[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of roles) {
    for (const role of items) {
      const meta = metaOf(role)
      if (!meta.name) continue
      const rawRules = asObject(role).rules
      const rules = Array.isArray(rawRules) ? rawRules : []
      const wildcards: string[] = []
      for (const rule of rules) {
        const r = asObject(rule)
        for (const field of ['apiGroups', 'resources', 'verbs'] as const) {
          const values = Array.isArray(r[field]) ? r[field] : []
          if (values.includes('*')) wildcards.push(field)
        }
      }
      if (wildcards.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Wildcard in rule fields: ${[...new Set(wildcards)].join(', ')}`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * RoleBindings/ClusterRoleBindings that grant full admin rights (cluster-admin
 * or a role with '*' verbs on '*' resources) to subjects outside the system
 * (not system:*, not kube-system ServiceAccounts), or that reference a role or
 * ServiceAccount that does not exist. Built-in system bindings are skipped.
 */
export function riskyRbacBindings(input: {
  rolebindings: unknown[]
  clusterrolebindings: unknown[]
  roles: unknown[]
  clusterroles: unknown[]
  serviceaccounts: unknown[]
}): AnalysisFinding[] {
  const clusterRoles = new Map<string, unknown>()
  for (const r of input.clusterroles) clusterRoles.set(metaOf(r).name, r)
  const roles = new Map<string, unknown>()
  for (const r of input.roles) roles.set(`${metaOf(r).namespace}/${metaOf(r).name}`, r)
  const serviceAccounts = new Set(
    input.serviceaccounts.map((sa) => `${metaOf(sa).namespace}/${metaOf(sa).name}`),
  )
  const findings: AnalysisFinding[] = []
  const bindings = [
    ...input.clusterrolebindings.map((b) => ({ resourceType: 'clusterrolebindings' as const, b })),
    ...input.rolebindings.map((b) => ({ resourceType: 'rolebindings' as const, b })),
  ]
  for (const { resourceType, b } of bindings) {
    const meta = metaOf(b)
    if (!meta.name || meta.name.startsWith('system:')) continue
    if (meta.labels['kubernetes.io/bootstrapping'] === 'rbac-defaults') continue
    const roleRef = asObject(asObject(b).roleRef)
    const roleKind = typeof roleRef.kind === 'string' ? roleRef.kind : ''
    const roleName = typeof roleRef.name === 'string' ? roleRef.name : ''
    const role =
      roleKind === 'Role' ? roles.get(`${meta.namespace}/${roleName}`) : clusterRoles.get(roleName)
    const problems: string[] = []
    if (role === undefined) problems.push(`references missing ${roleKind || 'role'} "${roleName}"`)

    const rawSubjects = asObject(b).subjects
    const subjects = Array.isArray(rawSubjects) ? rawSubjects.map(asObject) : []
    const external: string[] = []
    for (const s of subjects) {
      const kind = typeof s.kind === 'string' ? s.kind : ''
      const name = typeof s.name === 'string' ? s.name : ''
      if (kind === 'ServiceAccount') {
        const ns = typeof s.namespace === 'string' && s.namespace ? s.namespace : meta.namespace
        if (!serviceAccounts.has(`${ns}/${name}`)) {
          problems.push(`subject ServiceAccount ${ns}/${name} does not exist`)
        }
        if (ns !== 'kube-system') external.push(`ServiceAccount ${ns}/${name}`)
      } else if (!name.startsWith('system:')) {
        external.push(`${kind} ${name}`)
      }
    }
    const admin = roleName === 'cluster-admin' || (role !== undefined && grantsEverything(role))
    if (admin && external.length > 0) {
      problems.unshift(`grants full admin (${roleName}) to ${external.join(', ')}`)
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join('; '),
        ref: ref(resourceType, meta),
      })
    }
  }
  return findings
}

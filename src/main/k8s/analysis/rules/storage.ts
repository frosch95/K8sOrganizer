import type { AnalysisFinding } from '@shared/ipc'

import {
  asObject,
  metaOf,
  podConfigReferences,
  podPvcReferences,
  ref,
  specOf,
  statusOf,
} from '../helpers'

/**
 * PVCs that are not Bound (Pending/Lost) and PVs in Failed phase — classic
 * storage problems that leave pods unschedulable.
 */
export function pvcNotBound(
  persistentvolumeclaims: unknown[],
  persistentvolumes: unknown[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pvc of persistentvolumeclaims) {
    const meta = metaOf(pvc)
    if (!meta.name || !meta.namespace) continue
    const phase = typeof statusOf(pvc).phase === 'string' ? (statusOf(pvc).phase as string) : ''
    if (phase && phase !== 'Bound') {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `PVC phase: ${phase || 'unknown'} (not Bound)`,
        ref: ref('persistentvolumeclaims', meta),
      })
    }
  }
  for (const pv of persistentvolumes) {
    const meta = metaOf(pv)
    if (!meta.name) continue
    const phase = typeof statusOf(pv).phase === 'string' ? (statusOf(pv).phase as string) : ''
    if (phase === 'Failed') {
      findings.push({
        namespace: undefined,
        name: meta.name,
        message: 'PersistentVolume phase: Failed',
        ref: ref('persistentvolumes', meta),
      })
    }
  }
  return findings
}

/**
 * PVCs not mounted by any pod (spec.volumes[].persistentVolumeClaim).
 */
export function unusedPvcs(persistentvolumeclaims: unknown[], pods: unknown[]): AnalysisFinding[] {
  const used = podPvcReferences(pods)
  const findings: AnalysisFinding[] = []
  for (const pvc of persistentvolumeclaims) {
    const meta = metaOf(pvc)
    if (!meta.name || !meta.namespace) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not mounted by any pod (spec.volumes[].persistentVolumeClaim)',
        ref: ref('persistentvolumeclaims', meta),
      })
    }
  }
  return findings
}

/**
 * ServiceAccounts not referenced by any pod in the same namespace. Pods
 * without an explicit serviceAccountName implicitly use "default".
 */
export function unusedServiceAccounts(
  serviceaccounts: unknown[],
  pods: unknown[],
): AnalysisFinding[] {
  const used = new Set<string>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const sa =
      typeof spec.serviceAccountName === 'string' && spec.serviceAccountName
        ? spec.serviceAccountName
        : typeof spec.serviceAccount === 'string' && spec.serviceAccount
          ? spec.serviceAccount
          : 'default'
    used.add(`${meta.namespace}/${sa}`)
  }
  const findings: AnalysisFinding[] = []
  for (const sa of serviceaccounts) {
    const meta = metaOf(sa)
    if (!meta.name || !meta.namespace) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not used by any pod (spec.serviceAccountName)',
        ref: ref('serviceaccounts', meta),
      })
    }
  }
  return findings
}

const CONFIGMAP_AUTO_INJECTED = 'kube-root-ca.crt'

/**
 * ConfigMaps not referenced by any pod (volumes, envFrom, env valueFrom).
 * The automatically injected kube-root-ca.crt is never flagged.
 */
export function unusedConfigMaps(configmaps: unknown[], pods: unknown[]): AnalysisFinding[] {
  const used = podConfigReferences(pods).configMaps
  const findings: AnalysisFinding[] = []
  for (const cm of configmaps) {
    const meta = metaOf(cm)
    if (!meta.name || !meta.namespace) continue
    if (meta.name === CONFIGMAP_AUTO_INJECTED) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not referenced by any pod (volume, envFrom or env valueFrom)',
        ref: ref('configmaps', meta),
      })
    }
  }
  return findings
}

/**
 * Secrets not referenced by any pod. Service-account tokens and Helm release
 * secrets are managed by the cluster/Helm, not by pods, and are skipped.
 */
export function unusedSecrets(
  secrets: unknown[],
  pods: unknown[],
  serviceaccounts: unknown[] = [],
  ingresses: unknown[] = [],
): AnalysisFinding[] {
  const used = podConfigReferences(pods).secrets
  for (const serviceaccount of serviceaccounts) {
    const meta = metaOf(serviceaccount)
    if (!meta.name || !meta.namespace) continue
    const addReferences = (value: unknown) => {
      if (!Array.isArray(value)) return
      for (const item of value) {
        const name = asObject(item).name
        if (typeof name === 'string') used.add(`${meta.namespace}/${name}`)
      }
    }
    addReferences(asObject(serviceaccount).secrets)
    addReferences(asObject(serviceaccount).imagePullSecrets)
  }
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.namespace) continue
    const tlsEntries = specOf(ingress).tls
    if (!Array.isArray(tlsEntries)) continue
    for (const entry of tlsEntries) {
      const secretName = asObject(entry).secretName
      if (typeof secretName === 'string') used.add(`${meta.namespace}/${secretName}`)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const secret of secrets) {
    const meta = metaOf(secret)
    if (!meta.name || !meta.namespace) continue
    if (meta.type === 'kubernetes.io/service-account-token') continue
    if (meta.annotations['kubernetes.io/service-account.name']) continue
    if (meta.labels.owner === 'helm') continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message:
          'Not referenced by a pod, ServiceAccount, or Ingress (including image pull references)',
        ref: ref('secrets', meta),
      })
    }
  }
  return findings
}

/**
 * PersistentVolumes in phase Released (their claim was deleted, the volume and
 * its data are retained) or Failed (automatic reclamation failed). Both keep
 * storage allocated until an admin cleans them up.
 */
export function releasedPersistentVolumes(persistentvolumes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pv of persistentvolumes) {
    const meta = metaOf(pv)
    if (!meta.name) continue
    const phase = statusOf(pv).phase
    if (phase !== 'Released' && phase !== 'Failed') continue
    const claim = asObject(specOf(pv).claimRef)
    const claimName =
      typeof claim.name === 'string' ? `${String(claim.namespace ?? '')}/${claim.name}` : ''
    const policy = specOf(pv).persistentVolumeReclaimPolicy
    findings.push({
      name: meta.name,
      message: `Phase ${phase}${claimName ? `, former claim ${claimName}` : ''}${
        typeof policy === 'string' ? `, reclaim policy ${policy}` : ''
      }`,
      ref: ref('persistentvolumes', meta),
    })
  }
  return findings
}

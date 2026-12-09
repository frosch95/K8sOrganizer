/**
 * Canonical shape of a Kubernetes object as the app displays it. One shared
 * definition for the table columns, the overview sections, and the action
 * builders, instead of per-module copies with slightly different shapes.
 */
export interface K8sObject {
  metadata?: {
    name?: string
    namespace?: string
    creationTimestamp?: string
    labels?: Record<string, string>
    annotations?: Record<string, string>
  }
  spec?: Record<string, unknown>
  status?: Record<string, unknown>
}

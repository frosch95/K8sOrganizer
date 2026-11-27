import type { K8sOrganizerApi } from './index'

declare global {
  interface Window {
    k8sorganizer: K8sOrganizerApi
  }
}

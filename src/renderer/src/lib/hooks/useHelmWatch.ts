import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useUiStore } from '../../store/ui'

/**
 * Subscribes to the Helm release watch. The payload is the full release
 * list, so it goes straight into the cache; only the open release's detail
 * (a small, name-filtered request) is refetched.
 */
export function useHelmWatch(): void {
  const queryClient = useQueryClient()
  const connection = useUiStore((s) => s.connection)

  useEffect(() => {
    if (!connection) return
    window.k8sorganizer.startHelmWatch()
    const off = window.k8sorganizer.onHelmReleasesChanged((releases) => {
      queryClient.setQueryData(['helm-releases', connection.contextName], releases)
      queryClient.invalidateQueries({ queryKey: ['helm-detail'] })
    })
    return () => {
      off()
      window.k8sorganizer.stopHelmWatch()
    }
  }, [connection, queryClient])
}

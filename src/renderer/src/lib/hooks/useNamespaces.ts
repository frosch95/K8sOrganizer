import { useQuery } from '@tanstack/react-query'
import { useContextName } from '../../store/ui'

/** Namespaces of the connected cluster, cached per context. */
export function useNamespaces() {
  const contextName = useContextName()
  return useQuery({
    queryKey: ['namespaces', contextName],
    queryFn: () => window.k8sorganizer.listNamespaces(),
    enabled: !!contextName,
  })
}

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useContextName } from '../../store/ui'
import { type CrdEntry, crdEntriesOf } from '../crds'

/**
 * Installed CRDs of the connected cluster, mapped to navigation entries.
 * Without permission to list CRDs the main process returns none.
 */
export function useCrds(): CrdEntry[] {
  const contextName = useContextName()
  const { data } = useQuery({
    queryKey: ['crds', contextName],
    queryFn: () => window.k8sorganizer.listCrds(),
    enabled: !!contextName,
  })
  return useMemo(() => crdEntriesOf(data ?? []), [data])
}

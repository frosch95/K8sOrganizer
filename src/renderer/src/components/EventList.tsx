import type { ResourceType } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import { Bell, Loader2 } from 'lucide-react'
import { useT } from '../store/i18n'
import { Badge } from './ui/badge'
import { EmptyState } from './ui/empty-state'
import { ErrorMessage } from './ui/error-message'

interface K8sEvent {
  metadata?: { uid?: string }
  type?: string
  reason?: string
  message?: string
  count?: number
  lastTimestamp?: string
  eventTime?: string
}

function formatTime(ts?: string): string {
  if (!ts) return '-'
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString()
}

/** Events of the selected resource, newest first. */
export function EventList({
  resourceType,
  namespace,
  name,
}: {
  resourceType: ResourceType
  namespace: string
  name: string
}) {
  const t = useT()
  const { data, error, isLoading } = useQuery({
    queryKey: ['events', resourceType, namespace, name],
    queryFn: () => window.k8sorganizer.listEvents({ resourceType, namespace, name }),
    // Events don't always coincide with a change of the watched resource, so
    // poll lightly in addition to the watch-driven invalidation.
    refetchInterval: 10000,
  })

  const events = (data ?? []) as K8sEvent[]

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <h3 className="text-xs font-semibold text-ink">{t('events.title')}</h3>
        <span className="text-xs text-ink-2 tabular">{events.length}</span>
      </div>
      {isLoading && (<p className="flex items-center gap-2 p-4 text-xs text-ink-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('common.loading')}</p>)}
      {error && (
        <div className="p-4">
          <ErrorMessage message={(error as Error).message} />
        </div>
      )}
      <div className="flex-1 overflow-auto">
        {events.length === 0 && !isLoading ? (
          <EmptyState
            icon={Bell}
            title={t('events.noEvents')}
            description={t('events.noEventsDesc', { name })}
          />
        ) : (
          <ul>
            {events.map((ev) => (
              <li
                key={
                  ev.metadata?.uid ?? `${ev.lastTimestamp ?? ev.eventTime ?? ''}-${ev.reason ?? ''}`
                }
                className="border-b border-line px-4 py-2"
              >
                <div className="flex items-center gap-2">
                  <Badge variant={ev.type === 'Warning' ? 'warn' : 'info'}>
                    {ev.type ?? 'Normal'}
                  </Badge>
                  <span className="text-xs font-medium text-ink">{ev.reason ?? '-'}</span>
                  {typeof ev.count === 'number' && ev.count > 1 && (
                    <Badge variant="neutral">x{ev.count}</Badge>
                  )}
                  <span className="ml-auto shrink-0 text-xs text-ink-2 tabular">
                    {formatTime(ev.lastTimestamp ?? ev.eventTime)}
                  </span>
                </div>
                {ev.message && <p className="mt-1 break-words text-xs text-ink-2">{ev.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

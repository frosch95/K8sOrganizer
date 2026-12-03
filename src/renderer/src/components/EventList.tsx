import type { ResourceType } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { useT } from '../store/i18n'
import { useContextName } from '../store/ui'
import { Badge } from './ui/badge'
import { EmptyState } from './ui/empty-state'
import { ErrorMessage } from './ui/error-message'
import { LoadingState } from './ui/loading'

interface K8sEvent {
  metadata?: { uid?: string }
  type?: string
  reason?: string
  message?: string
  count?: number
  /** Deserialized as Date by the k8s client. */
  lastTimestamp?: string | Date
  eventTime?: string | Date
}

function formatTime(ts?: string | Date): string {
  if (!ts) return '-'
  // The k8s client deserializes date-time fields as Date objects.
  const d = ts instanceof Date ? ts : new Date(ts)
  return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString()
}

/** Stable string key for an event, safe for Date-typed timestamps. */
function eventKey(ev: K8sEvent): string {
  if (ev.metadata?.uid) return ev.metadata.uid
  const ts = ev.lastTimestamp ?? ev.eventTime ?? ''
  return `${ts instanceof Date ? ts.toISOString() : ts}-${ev.reason ?? ''}`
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
  const contextName = useContextName()
  const { data, error, isLoading } = useQuery({
    queryKey: ['events', contextName, resourceType, namespace, name],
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
      {isLoading && <LoadingState label={t('common.loading')} />}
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
              <li key={eventKey(ev)} className="border-b border-line px-4 py-2">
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

import { Zap } from 'lucide-react'
import { useState } from 'react'
import { type ActionDef, type ActionId, type ActionOptions, actionsFor } from '../lib/actions'
import type { K8sObject } from '../lib/k8s/types'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Input } from './ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

const nameOf = (i: K8sObject) =>
  i.metadata?.namespace ? `${i.metadata.namespace}/${i.metadata.name}` : (i.metadata?.name ?? '')

/**
 * Menu with the actions of a resource kind (restart, scale, cordon, ...) for
 * one object (detail view) or the selected rows (bulk bar). Asks for
 * confirmation or a replica count where needed, then calls onRun.
 */
export function ResourceActions({
  resourceType,
  items,
  onRun,
  disabled,
  variant,
}: {
  resourceType: string
  items: K8sObject[]
  onRun: (id: ActionId, options: ActionOptions) => void
  disabled?: boolean
  /** icon: square button for the detail header; button: labeled, for the bulk bar. */
  variant: 'icon' | 'button'
}) {
  const t = useT()
  const [pending, setPending] = useState<ActionDef | null>(null)
  const [replicas, setReplicas] = useState('1')
  const actions = actionsFor(resourceType, items)
  if (actions.length === 0) return null

  const label = (a: ActionDef) => t(`actions.${a.id}`)
  const choose = (a: ActionDef) => {
    if (a.replicas) {
      const current = items.length === 1 ? (items[0].spec as { replicas?: number })?.replicas : 1
      setReplicas(String(current ?? 1))
    }
    if (a.replicas || a.confirm || a.danger) setPending(a)
    else onRun(a.id, {})
  }
  const confirm = () => {
    if (!pending) return
    const parsed = Number(replicas)
    if (pending.replicas && (!Number.isInteger(parsed) || parsed < 0)) return
    setPending(null)
    onRun(pending.id, pending.replicas ? { replicas: parsed } : {})
  }

  const trigger =
    variant === 'icon' ? (
      <Button variant="secondary" size="icon" disabled={disabled} aria-label={t('actions.menu')}>
        <Zap className="h-3.5 w-3.5" />
      </Button>
    ) : (
      <Button variant="secondary" size="sm" disabled={disabled}>
        <Zap className="h-3.5 w-3.5" />
        {t('actions.menu')}
      </Button>
    )

  return (
    <>
      {/* Non-modal, so opening a dialog from an item doesn't leave the page locked. */}
      <DropdownMenu modal={false}>
        {variant === 'icon' ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{t('actions.menu')}</TooltipContent>
          </Tooltip>
        ) : (
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        )}
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t('actions.menu')}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {actions.map((a) => (
            <DropdownMenuItem
              key={a.id}
              onSelect={() => choose(a)}
              className={a.danger ? 'text-error' : undefined}
            >
              {label(a)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        {pending && (
          <DialogContent className="w-[440px]">
            <DialogTitle>
              {t('actions.confirmTitle', { action: label(pending), count: items.length })}
            </DialogTitle>
            <DialogDescription>{t(`actions.${pending.id}Desc`)}</DialogDescription>
            {pending.replicas && (
              <div className="mt-4 flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  value={replicas}
                  onChange={(e) => setReplicas(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && confirm()}
                  className="w-24"
                  aria-label={t('actions.replicas')}
                  autoFocus
                />
                <span className="text-xs text-ink-2">{t('actions.replicas')}</span>
              </div>
            )}
            <div className="mt-3 max-h-48 overflow-auto rounded-md border border-line">
              {items.map((i) => (
                <div
                  key={nameOf(i)}
                  className="truncate border-b border-line px-2 py-1 text-[11px] text-ink-2 last:border-0"
                >
                  {nameOf(i)}
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPending(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant={pending.danger ? 'danger' : 'primary'} size="sm" onClick={confirm}>
                {label(pending)}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}

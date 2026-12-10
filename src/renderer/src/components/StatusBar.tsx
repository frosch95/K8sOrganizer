import { Languages, Loader2, Moon, Sun, Wifi } from 'lucide-react'

import { useT } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { useI18nStore } from '../store/i18n'
import { useUiStore } from '../store/ui'

import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

const LOCALE_NAMES: Record<string, string> = { en: 'English', de: 'Deutsch' }

export function StatusBar() {
  const t = useT()
  const connection = useUiStore((s) => s.connection)
  const connectingContext = useUiStore((s) => s.connectingContext)
  const connectError = useUiStore((s) => s.connectError)
  const lastUpdated = useUiStore((s) => s.lastUpdated)
  const theme = useThemeStore((s) => s.theme)
  const toggle = useThemeStore((s) => s.toggle)
  const locale = useI18nStore((s) => s.locale)
  const setLocale = useI18nStore((s) => s.setLocale)

  return (
    <footer className="flex h-7 items-center gap-2 border-t border-line bg-panel px-3 text-[11px] text-ink-2">
      {connection ? (
        <>
          <Badge variant="ok">
            <Wifi className="h-3 w-3" /> {t('statusbar.connected')}
          </Badge>
          <span className="truncate">{connection.contextName}</span>
          {connection.version && <span className="tabular">{connection.version}</span>}
          {lastUpdated && (
            <span className="text-ink-3" title={new Date(lastUpdated).toLocaleString()}>
              {t('statusbar.lastUpdated', {
                time: new Date(lastUpdated).toLocaleTimeString(),
              })}
            </span>
          )}
        </>
      ) : connectingContext ? (
        <Badge variant="info">
          <Loader2 className="h-3 w-3 animate-spin" />{' '}
          {t('statusbar.connecting', { context: connectingContext })}
        </Badge>
      ) : connectError ? (
        <Badge variant="error" title={connectError.message}>
          {t('statusbar.connectError', { context: connectError.context })}
        </Badge>
      ) : (
        <Badge variant="neutral">{t('statusbar.notConnected')}</Badge>
      )}
      <span className="ml-auto" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t('statusbar.language')}>
            <Languages className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>{t('statusbar.language')}</DropdownMenuLabel>
          {(['en', 'de'] as const).map((l) => (
            <DropdownMenuCheckboxItem
              key={l}
              checked={locale === l}
              onCheckedChange={() => setLocale(l)}
            >
              {LOCALE_NAMES[l]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon" onClick={toggle} aria-label={t('statusbar.toggleTheme')}>
        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </Button>
    </footer>
  )
}

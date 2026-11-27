import { Moon, Sun, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import { initTheme, setTheme, type Theme } from '../lib/theme'
import { useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

export function StatusBar() {
  const connection = useUiStore((s) => s.connection)
  const [theme, setThemeState] = useState<Theme>(() => initTheme())

  useEffect(() => {
    initTheme()
  }, [])

  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  return (
    <footer className="flex h-7 items-center gap-3 border-t border-line bg-panel px-3 text-[11px] text-ink-2">
      {connection ? (
        <>
          <Badge variant="ok">
            <Wifi className="h-3 w-3" /> connected
          </Badge>
          <span className="truncate">{connection.contextName}</span>
          {connection.version && <span className="tabular">{connection.version}</span>}
        </>
      ) : (
        <Badge variant="neutral">not connected</Badge>
      )}
      <span className="ml-auto" />
      <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">
        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </Button>
    </footer>
  )
}

export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'k8sorganizer-theme'

export function resolveInitialTheme(stored: string | null, systemDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored
  return systemDark ? 'dark' : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('light', theme === 'light')
}

export function initTheme(): Theme {
  const stored = localStorage.getItem(THEME_STORAGE_KEY)
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const theme = resolveInitialTheme(stored, systemDark)
  applyTheme(theme)
  return theme
}

export function setTheme(theme: Theme): void {
  localStorage.setItem(THEME_STORAGE_KEY, theme)
  applyTheme(theme)
}

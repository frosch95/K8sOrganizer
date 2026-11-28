import { create } from 'zustand'
import { updateSettings } from '../lib/settings'
import { initTheme, setTheme as persistTheme, type Theme } from '../lib/theme'

interface ThemeState {
  theme: Theme
  toggle: () => void
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initTheme(),
  toggle: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark'
    persistTheme(next)
    updateSettings({ theme: next })
    set({ theme: next })
  },
}))

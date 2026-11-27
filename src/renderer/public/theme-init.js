// Runs before first paint to set the .light class and avoid a theme flash.
// Keep the storage key in sync with src/renderer/src/lib/theme.ts.
var stored = null
var systemDark = false
try {
  stored = localStorage.getItem('k8sorganizer-theme')
  systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
} catch (e) {
  // private mode etc. — fall through to defaults
}
if (stored === 'light' || (stored !== 'dark' && !systemDark)) {
  document.documentElement.classList.add('light')
}

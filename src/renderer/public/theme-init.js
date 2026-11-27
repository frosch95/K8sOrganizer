// Runs before first paint to set the .light class and avoid a theme flash.
// Keep the storage key in sync with src/renderer/src/lib/theme.ts.
try {
  var stored = localStorage.getItem('k8sorganizer-theme')
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  if (stored === 'light' || (stored !== 'dark' && !systemDark)) {
    document.documentElement.classList.add('light')
  }
} catch (e) {
  /* private mode etc. — default dark */
}

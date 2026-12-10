// Runs before first paint to set the .light class and document.lang and
// avoid a theme flash. Reads the unified settings key first (see
// src/renderer/src/lib/settings.ts), then the legacy single keys.
function readSettings() {
  var settings = {}
  try {
    settings = JSON.parse(localStorage.getItem('k8sorganizer-settings') || '{}') || {}
  } catch {
    // corrupted JSON — fall through to legacy keys
  }
  return {
    theme: settings.theme || null,
    locale: settings.locale || null,
  }
}

var stored = null
var systemDark = false
var s
try {
  s = readSettings()
  stored = s.theme || localStorage.getItem('k8sorganizer-theme')
  systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
} catch {
  // private mode etc. — fall through to defaults
}
if (stored === 'light' || (stored !== 'dark' && !systemDark)) {
  document.documentElement.classList.add('light')
}

// Set the document language before first paint (same resolution as
// src/renderer/src/lib/i18n.ts: stored locale, then browser language).
var locale = null
try {
  locale = readSettings().locale || localStorage.getItem('k8sorganizer-locale')
} catch {
  // private mode etc. — fall through to defaults
}
if (locale !== 'en' && locale !== 'de') {
  locale = (navigator.language || 'en').toLowerCase().startsWith('de') ? 'de' : 'en'
}
document.documentElement.lang = locale

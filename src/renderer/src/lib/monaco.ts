// Side-effect module: configures Monaco and registers a lightweight YAML
// tokenizer. Import once in main.tsx before any editor is created.
//
// We deliberately do NOT use monaco-yaml: its prebuilt worker bundle cannot
// be loaded reliably as an ES module worker under Vite (bare imports +
// CommonJS shim). A monarch tokenizer gives us highlighting without any
// worker; folding falls back to indentation-based folding.
import * as monaco from 'monaco-editor'
import editorWorker from '../../../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js?worker'

self.MonacoEnvironment = {
  getWorker(_workerId: string, _label: string) {
    return new editorWorker()
  },
}

// Minimal YAML monarch tokenizer: keys, strings, numbers, booleans/null,
// comments, list dashes, document markers.
monaco.languages.register({ id: 'yaml' })
monaco.languages.setMonarchTokensProvider('yaml', {
  defaultToken: '',
  tokenPostfix: '.yaml',
  brackets: [
    { open: '{', close: '}', token: 'delimiter.bracket' },
    { open: '[', close: ']', token: 'delimiter.bracket' },
  ],
  tokenizer: {
    root: [
      [/^---.*/, 'keyword'],
      [/^\.\.\..*/, 'keyword'],
      [/^\s*-\s/, 'delimiter'],
      [/\s*#.*$/, 'comment'],
      // key: value
      [/^(\s*)([^\n#]+?)(:)(?=\s|$)/, ['white', 'key', 'delimiter']],
      [/"[^"]*"/, 'string'],
      [/'[^']*'/, 'string'],
      [/\b(true|false|null|~)\b/i, 'keyword'],
      [/[-+]?\d+(\.\d+)?([eE][-+]?\d+)?/, 'number'],
      [/(:)\s*$/, 'delimiter'],
      [/[{}[\],&*]/, 'delimiter'],
    ],
  },
})

// Colors mirror the CSS tokens in style.css (dark default / .light override).
monaco.editor.defineTheme('k8s-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'key.yaml', foreground: '9aa5e8' },
    { token: 'string.yaml', foreground: '9ccf9c' },
    { token: 'number.yaml', foreground: 'e8a36e' },
    { token: 'keyword.yaml', foreground: 'c78fe8' },
    { token: 'comment.yaml', foreground: '6b7280' },
    { token: 'delimiter.yaml', foreground: '9ca3af' },
  ],
  colors: {
    'editor.background': '#16171c',
    'editor.foreground': '#f7f8f8',
    'editor.lineHighlightBackground': '#1e1f25',
    'editorLineNumber.foreground': '#6b7280',
    'editorCursor.foreground': '#7c86e8',
    'minimap.background': '#16171c',
  },
})

monaco.editor.defineTheme('k8s-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'key.yaml', foreground: '3b5cd6' },
    { token: 'string.yaml', foreground: '1a7f37' },
    { token: 'number.yaml', foreground: 'b3541e' },
    { token: 'keyword.yaml', foreground: '8250df' },
    { token: 'comment.yaml', foreground: '9ca3af' },
    { token: 'delimiter.yaml', foreground: '6b7280' },
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#18181b',
    'editor.lineHighlightBackground': '#f4f4f5',
    'editorLineNumber.foreground': '#9ca3af',
    'editorCursor.foreground': '#4c56c0',
    'minimap.background': '#ffffff',
  },
})

export { monaco }

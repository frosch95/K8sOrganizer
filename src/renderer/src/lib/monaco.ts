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
    { token: 'key.yaml', foreground: '8ab4f8' },
    { token: 'string.yaml', foreground: 'a5d6a7' },
    { token: 'number.yaml', foreground: 'f78c6c' },
    { token: 'keyword.yaml', foreground: 'c792ea' },
    { token: 'comment.yaml', foreground: '5c6773' },
    { token: 'delimiter.yaml', foreground: '9aa0ab' },
  ],
  colors: {
    'editor.background': '#14161c',
    'editor.foreground': '#e8eaee',
    'editor.lineHighlightBackground': '#1c1f27',
    'editorLineNumber.foreground': '#5c6773',
    'editorCursor.foreground': '#5b8def',
    'minimap.background': '#14161c',
  },
})

monaco.editor.defineTheme('k8s-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'key.yaml', foreground: '1a56c4' },
    { token: 'string.yaml', foreground: '1a7f37' },
    { token: 'number.yaml', foreground: 'b3541e' },
    { token: 'keyword.yaml', foreground: '8250df' },
    { token: 'comment.yaml', foreground: '8b949e' },
    { token: 'delimiter.yaml', foreground: '6b7078' },
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1a1c20',
    'editor.lineHighlightBackground': '#f0f0f2',
    'editorLineNumber.foreground': '#8b949e',
    'editorCursor.foreground': '#3b6fd4',
    'minimap.background': '#ffffff',
  },
})

export { monaco }

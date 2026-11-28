// Side-effect module: configures Monaco workers and our app themes.
// Import once in main.tsx before any editor is created.
import * as monaco from 'monaco-editor'
import { configureMonacoYaml } from 'monaco-yaml'
// Relative worker imports bypass the packages' exports maps (which rolldown
// and the dev resolver both struggle with) while still being bundled by the
// vite worker plugin.
import editorWorker from '../../../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js?worker'
import yamlWorker from '../../../../node_modules/monaco-yaml/yaml.worker.js?worker'

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'yaml') return new yamlWorker()
    return new editorWorker()
  },
}

// monaco-worker-manager (used by monaco-yaml) calls createWebWorker with the
// legacy { label, moduleId } options, but monaco-editor 0.58 expects a
// `worker` descriptor. Translate the old format so the yaml worker is used.
const originalCreateWebWorker = monaco.editor.createWebWorker.bind(monaco.editor)
monaco.editor.createWebWorker = ((
  opts: { worker?: unknown; label?: string; moduleId?: string } & Record<string, unknown>,
) => {
  if (opts && opts.worker === undefined && opts.moduleId !== undefined) {
    return originalCreateWebWorker({
      ...opts,
      worker: { label: opts.label, moduleId: opts.moduleId },
    } as never)
  }
  return originalCreateWebWorker(opts as never)
}) as typeof monaco.editor.createWebWorker

configureMonacoYaml(monaco, {
  enableSchemaRequest: false,
  hover: true,
  completion: true,
  validate: true,
})

// Colors mirror the CSS tokens in style.css (dark default / .light override).
monaco.editor.defineTheme('k8s-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'key', foreground: '8ab4f8' },
    { token: 'string', foreground: 'a5d6a7' },
    { token: 'number', foreground: 'f78c6c' },
    { token: 'keyword', foreground: 'c792ea' },
    { token: 'comment', foreground: '5c6773' },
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
    { token: 'key', foreground: '1a56c4' },
    { token: 'string', foreground: '1a7f37' },
    { token: 'number', foreground: 'b3541e' },
    { token: 'keyword', foreground: '8250df' },
    { token: 'comment', foreground: '8b949e' },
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

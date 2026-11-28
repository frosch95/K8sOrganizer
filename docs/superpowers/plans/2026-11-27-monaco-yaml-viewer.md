# Monaco YAML Viewer (Read-Only) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the plain `<pre>` YAML view in the resource detail panel with a read-only Monaco editor (syntax highlighting, folding, Ctrl+F search, minimap), synced with the app's light/dark theme.

**Architecture:** `src/renderer/src/lib/monaco.ts` configures `MonacoEnvironment` (Vite `?worker` imports for editor + YAML workers) and defines the `k8s-dark`/`k8s-light` Monaco themes from our CSS tokens. A small zustand `useThemeStore` becomes the single source for the current theme (StatusBar toggle + editor follow it). `YamlEditor.tsx` wraps a read-only Monaco instance with `automaticLayout`. `ResourceDetail` renders it in the YAML tab.

**Tech Stack:** monaco-editor (installed), monaco-yaml + yaml (new), zustand, React 19, Vite 8, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-27-monaco-yaml-viewer-design.md`

---

### Task 1: Install YAML language support for Monaco

- [ ] **Step 1:** `pnpm add monaco-yaml yaml`
- [ ] **Step 2:** Verify — `pnpm typecheck && pnpm exec biome check .`
- [ ] **Step 3:** Commit — `git add -A && git commit -m "chore: add monaco-yaml and yaml for Monaco YAML support"`

### Task 2: Monaco environment + custom themes — `src/renderer/src/lib/monaco.ts`

**Files:**

- Create: `src/renderer/src/lib/monaco.ts`
- Modify: `src/renderer/src/main.tsx` (import the setup for side effects)

- [ ] **Step 1: Create `src/renderer/src/lib/monaco.ts`** (complete content)

```ts
// Side-effect module: configures Monaco workers and our app themes.
// Import once in main.tsx before any editor is created.
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import yamlWorker from 'monaco-yaml/yaml.worker?worker'
import { configureMonacoYaml } from 'monaco-yaml'

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'yaml') return new yamlWorker()
    return new editorWorker()
  },
}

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
```

- [ ] **Step 2: Modify `src/renderer/src/main.tsx`** — add `import './lib/monaco'` next to the other imports.
- [ ] **Step 3:** Verify — `pnpm typecheck && pnpm build && pnpm exec biome check --write .`
- [ ] **Step 4:** Commit — `git add -A src && git commit -m "feat: configure Monaco workers, monaco-yaml and k8s-dark/k8s-light themes"`

### Task 3: Shared theme store — `src/renderer/src/store/theme.ts`

**Files:**

- Create: `src/renderer/src/store/theme.ts`
- Modify: `src/renderer/src/components/StatusBar.tsx` (use the store instead of local state)

- [ ] **Step 1: Create `src/renderer/src/store/theme.ts`**

```ts
import { create } from 'zustand'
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
    set({ theme: next })
  },
}))
```

- [ ] **Step 2: Rewrite `StatusBar.tsx`** to consume the store:

```tsx
import { Moon, Sun, Wifi } from 'lucide-react'
import { useThemeStore } from '../store/theme'
import { useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

export function StatusBar() {
  const connection = useUiStore((s) => s.connection)
  const theme = useThemeStore((s) => s.theme)
  const toggle = useThemeStore((s) => s.toggle)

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
```

- [ ] **Step 3:** Verify — `pnpm typecheck && pnpm build && pnpm exec biome check --write .`
- [ ] **Step 4:** Commit — `git add -A src && git commit -m "feat: shared theme store so status bar and editor stay in sync"`

### Task 4: `YamlEditor` component — `src/renderer/src/components/YamlEditor.tsx`

**Files:**

- Create: `src/renderer/src/components/YamlEditor.tsx`

- [ ] **Step 1: Create the component** (complete content)

```tsx
import { useEffect, useRef } from 'react'
import { monaco } from '../lib/monaco'
import { useThemeStore } from '../store/theme'

export function YamlEditor({ value }: { value: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const theme = useThemeStore((s) => s.theme)

  // Create the editor once.
  useEffect(() => {
    if (!containerRef.current) return
    const editor = monaco.editor.create(containerRef.current, {
      value,
      language: 'yaml',
      readOnly: true,
      theme: theme === 'dark' ? 'k8s-dark' : 'k8s-light',
      minimap: { enabled: true },
      folding: true,
      fontSize: 12,
      tabSize: 2,
      automaticLayout: true,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      scrollbar: { vertical: 'auto', horizontal: 'auto' },
    })
    editorRef.current = editor
    return () => {
      editor.dispose()
      editorRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Update the document when the resource changes (skip if identical).
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const model = editor.getModel()
    if (model && model.getValue() !== value) model.setValue(value)
  }, [value])

  // Follow the app theme.
  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'k8s-dark' : 'k8s-light')
  }, [theme])

  return <div ref={containerRef} className="h-full w-full" data-testid="yaml-editor" />
}
```

- [ ] **Step 2:** Verify — `pnpm typecheck && pnpm build && pnpm exec biome check --write .`
- [ ] **Step 3:** Commit — `git add src/renderer/src/components/YamlEditor.tsx && git commit -m "feat: YamlEditor component (read-only Monaco, minimap, folding, theme-synced)"`

### Task 5: Use YamlEditor in the detail panel

**Files:**

- Modify: `src/renderer/src/components/ResourceDetail.tsx`

- [ ] **Step 1:** In the YAML `TabsContent`, replace

```tsx
;<pre className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-ink">{yaml}</pre>
```

with

```tsx
;<div className="flex-1 overflow-hidden">
  <YamlEditor value={yaml} />
</div>
```

and add the import: `import { YamlEditor } from './YamlEditor'`

- [ ] **Step 2:** Verify — `pnpm typecheck && pnpm build && pnpm test && pnpm exec biome check --write .`
- [ ] **Step 3:** Commit — `git commit -am "feat: use Monaco YamlEditor in the detail panel YAML tab"`

---

## Final verification

```bash
pnpm exec biome check .
pnpm typecheck
pnpm test
pnpm build
```
All must pass. Then run `pnpm dev`, connect a cluster, open a resource: the YAML tab shows highlighted YAML with folding + minimap; toggling the theme in the status bar switches the editor theme too.

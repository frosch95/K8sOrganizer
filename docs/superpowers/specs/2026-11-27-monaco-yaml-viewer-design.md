# Monaco YAML Viewer (Read-Only) — Design

Date: 2026-11-27
Status: approved by user

Goal: replace the plain `<pre>` YAML view in the detail panel with a real
Monaco editor in read-only mode — syntax highlighting, folding, search
(Ctrl+F), minimap — synced with the app's light/dark theme.

## 1. Monaco setup & workers

- New module `src/renderer/src/lib/monaco.ts` sets `self.MonacoEnvironment`
  with Vite `?worker` imports for `editor.worker` and the YAML worker.
- Packages: `monaco-editor` (already installed), add `monaco-yaml` + `yaml`
  for YAML language support (own worker, schema validation later).
- Two custom Monaco themes `k8s-dark` / `k8s-light` mirroring the CSS tokens
  from `style.css`, switched together with the app theme.

## 2. `YamlEditor` component

- `src/renderer/src/components/YamlEditor.tsx`
- Props: `value: string`, `theme: 'k8s-dark' | 'k8s-light'`
- Options: `readOnly: true`, minimap on, folding on, `fontSize: 12`,
  `automaticLayout: true`, `scrollBeyondLastLine: false`,
  `renderLineHighlight: 'line'`; find widget (Ctrl+F) built-in.
- `FitAddon` for initial sizing.

## 3. Integration

- `ResourceDetail.tsx`: YAML tab renders `<YamlEditor value={yaml} theme={...} />`
  instead of `<pre>`.
- Theme comes from a small shared theme store so editor and app theme stay in
  sync when toggled in the status bar.

## Out of scope (ticket A2 in docs/backlog.md)

Editable mode with Apply (Ctrl+S) / Revert, requiring the `ApplyYaml` IPC
implementation in the main process.

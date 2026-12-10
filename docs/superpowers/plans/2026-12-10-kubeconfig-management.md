# KubeConfig Management — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administer kubeconfig entries (contexts, clusters, users) from the app — set default, delete, edit, add — via a "Manage KubeConfig" dialog, backed by a typed IPC layer and an atomic kubeconfig store in the main process.

**Architecture:** A new `KubeConfigStore` (`src/main/k8s/kubeconfig-store.ts`) reads/writes a selected kubeconfig file (resolved `KUBECONFIG` list, fallback `~/.kube/config`) using `@kubernetes/client-node`'s `KubeConfig` (`loadFromFile` / `exportConfig`) plus the `yaml` package for validation; writes are atomic (temp file + rename). New typed channels in `src/shared/ipc.ts`, handlers in `src/main/k8s/ipc.ts`, preload wrappers in `src/preload/index.ts`. The renderer gets a `KubeConfigDialog` with tabs Contexts/Clusters/Users: contexts edited as a form, clusters/users as YAML in Monaco. The currently connected context is locked against edit/delete.

**Tech Stack:** Electron, `@kubernetes/client-node` 2.x, `yaml`, React 19, zustand, Radix dialog/tabs, Monaco (existing `src/renderer/src/lib/monaco.ts`), vitest, biome. Runtime commands: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build` (repo scripts are npm-run; pnpm lockfile exists — use `pnpm` or `npm run` consistently with the repo).

**Spec:** `docs/superpowers/specs/2026-12-10-kubeconfig-management-design.md`

---

### Task 1: Shared IPC contract — `src/shared/ipc.ts`

**Files:**

- Modify: `src/shared/ipc.ts`

- [ ] **Step 1:** Add channel names to `IpcChannel`:

```ts
  ListKubeConfigFiles: 'k8s:kubeconfig-files',
  ListKubeConfigEntries: 'k8s:kubeconfig-list',
  SaveKubeConfigEntry: 'k8s:kubeconfig-save-entry',
  DeleteKubeConfigEntry: 'k8s:kubeconfig-delete-entry',
  SetDefaultKubeContext: 'k8s:kubeconfig-set-default',
```

- [ ] **Step 2:** Add event to `IpcEvent`: `KubeConfigChanged: 'k8s:kubeconfig-changed'`
- [ ] **Step 3:** Add payload types (after `KubeContextInfo`):

```ts
export type KubeConfigEntryKind = 'context' | 'cluster' | 'user'

export interface KubeConfigContextEntry {
  name: string
  cluster: string
  user: string
  namespace?: string
}

/** Raw cluster/user entry as a plain object (credentials included); always has `name`. */
export type KubeConfigNamedEntry = Record<string, unknown> & { name: string }

export interface KubeConfigFileContent {
  currentContext: string
  contexts: KubeConfigContextEntry[]
  clusters: KubeConfigNamedEntry[]
  users: KubeConfigNamedEntry[]
}

export interface SaveKubeConfigEntryArgs {
  file: string
  kind: KubeConfigEntryKind
  /** Name of the entry being replaced; omit when adding a new one. */
  name?: string
  /** Set for kind === 'context' (structured form). */
  context?: KubeConfigContextEntry
  /** Set for kind === 'cluster' | 'user': a single-entry YAML document. */
  yaml?: string
}

export interface KubeConfigChangedPayload {
  file: string
  content: KubeConfigFileContent
}
```

- [ ] **Step 4:** Verify — `npm run typecheck` (must pass; nothing references the new symbols yet).
- [ ] **Step 5:** Commit — `git add src/shared/ipc.ts && git commit -m "feat: IPC contract for kubeconfig entry management"`

### Task 2: Kubeconfig store in main — `src/main/k8s/kubeconfig-store.ts` + tests

**Files:**

- Create: `src/main/k8s/kubeconfig-store.ts`
- Create: `src/main/k8s/kubeconfig-store.test.ts`

- [ ] **Step 1:** Write failing tests in `kubeconfig-store.test.ts` using a temp kubeconfig file (pattern from `ipc.test.ts`: `tmpdir()` + `join()`, write a small kubeconfig YAML with 2 contexts / 2 clusters / 2 users, `afterEach` rm). Cover:
  - `listFiles()` returns `KUBECONFIG` split on `path.delimiter` when set (use `vi.stubEnv('KUBECONFIG', ...)`) and `[~/.kube/config]` otherwise.
  - `readFile(file)` returns contexts/clusters/users/currentContext of that file.
  - `saveEntry` with `kind: 'context'` adds a context; with `name` set it replaces; persists to disk (re-read file and assert); returns updated `KubeConfigFileContent`.
  - `saveEntry` with `kind: 'cluster'` + `yaml` parses the YAML single-entry document and upserts the cluster; invalid YAML throws; YAML without `name` throws.
  - Context validation: `cluster`/`user` must exist in the file, else throw.
  - `deleteEntry` removes the entry; deleting the file's `currentContext` clears it; deleting a cluster/user still referenced by a context throws.
  - `setDefault(file, name)` sets `current-context`; unknown name throws.
  - Writes are atomic: file content is valid YAML after each op (implicitly covered by re-reading).
- [ ] **Step 2:** Run `npx vitest run src/main/k8s/kubeconfig-store.test.ts` — expect FAIL (module not found).
- [ ] **Step 3:** Implement `kubeconfig-store.ts`:

```ts
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { KubeConfig } from '@kubernetes/client-node'
import { parse as parseYaml } from 'yaml'
import type {
  KubeConfigContextEntry,
  KubeConfigEntryKind,
  KubeConfigFileContent,
  KubeConfigNamedEntry,
  SaveKubeConfigEntryArgs,
} from '@shared/ipc'

/**
 * Reads and writes individual kubeconfig files. Separate from the loaded
 * KubeConfig that backs the active connection: edits go to the selected
 * file on disk; the manager reloads the merged default afterwards.
 */
export class KubeConfigStore {
  /** Resolved kubeconfig files: $KUBECONFIG (path-delimited) or ~/.kube/config. */
  listFiles(): string[] {
    const env = process.env.KUBECONFIG
    if (env) {
      const files = env.split(delimiter).filter(Boolean)
      if (files.length > 0) return files
    }
    return [join(homedir(), '.kube', 'config')]
  }

  private load(file: string): KubeConfig {
    if (!existsSync(file)) throw new Error(`Kubeconfig file not found: ${file}`)
    const kc = new KubeConfig()
    kc.loadFromFile(file)
    return kc
  }

  readFile(file: string): KubeConfigFileContent {
    const kc = this.load(file)
    return {
      currentContext: kc.getCurrentContext(),
      contexts: kc.getContexts().map((c) => ({
        name: c.name,
        cluster: c.cluster,
        user: c.user,
        namespace: c.namespace,
      })),
      clusters: kc.getClusters().map((c) => ({ ...c }) as KubeConfigNamedEntry),
      users: kc.getUsers().map((u) => ({ ...u }) as KubeConfigNamedEntry),
    }
  }

  saveEntry(args: SaveKubeConfigEntryArgs): KubeConfigFileContent {
    const kc = this.load(args.file)
    if (args.kind === 'context') {
      const ctx = args.context
      if (!ctx?.name || !ctx.cluster || !ctx.user) {
        throw new Error('Context needs name, cluster and user')
      }
      if (!kc.getClusters().some((c) => c.name === ctx.cluster)) {
        throw new Error(`Cluster "${ctx.cluster}" does not exist in ${args.file}`)
      }
      if (!kc.getUsers().some((u) => u.name === ctx.user)) {
        throw new Error(`User "${ctx.user}" does not exist in ${args.file}`)
      }
      const contexts = kc.getContexts().filter((c) => c.name !== (args.name ?? ctx.name))
      contexts.push({
        name: ctx.name,
        cluster: ctx.cluster,
        user: ctx.user,
        namespace: ctx.namespace,
      })
      this.persist(args.file, kc, { contexts })
    } else {
      if (!args.yaml) throw new Error('YAML payload required')
      let doc: unknown
      try {
        doc = parseYaml(args.yaml)
      } catch (err) {
        throw new Error(`Invalid YAML: ${err instanceof Error ? err.message : String(err)}`)
      }
      const entry = doc as KubeConfigNamedEntry
      if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string' || !entry.name) {
        throw new Error('YAML document must be a mapping with a "name" field')
      }
      const list = args.kind === 'cluster' ? kc.getClusters() : kc.getUsers()
      const next = list.filter((e) => e.name !== (args.name ?? entry.name))
      next.push(entry as never)
      this.persist(args.file, kc, args.kind === 'cluster' ? { clusters: next } : { users: next })
    }
    return this.readFile(args.file)
  }

  deleteEntry(file: string, kind: KubeConfigEntryKind, name: string): KubeConfigFileContent {
    const kc = this.load(file)
    if (kind === 'context') {
      const contexts = kc.getContexts().filter((c) => c.name !== name)
      if (contexts.length === kc.getContexts().length) throw new Error(`Context not found: ${name}`)
      this.persist(file, kc, {
        contexts,
        currentContext: kc.getCurrentContext() === name ? '' : undefined,
      })
      return this.readFile(file)
    }
    const key = kind === 'cluster' ? 'clusters' : 'users'
    const list = kind === 'cluster' ? kc.getClusters() : kc.getUsers()
    const referenced = kc
      .getContexts()
      .some((c) => (kind === 'cluster' ? c.cluster : c.user) === name)
    if (referenced) {
      throw new Error(`Cannot delete ${kind} "${name}": still referenced by a context`)
    }
    const next = list.filter((e) => e.name !== name)
    if (next.length === list.length) throw new Error(`${kind} not found: ${name}`)
    this.persist(file, kc, { [key]: next } as Partial<{
      clusters: unknown[]
      users: unknown[]
      contexts: unknown[]
    }>)
    return this.readFile(file)
  }

  setDefault(file: string, contextName: string): KubeConfigFileContent {
    const kc = this.load(file)
    if (!kc.getContexts().some((c) => c.name === contextName)) {
      throw new Error(`Context not found in ${file}: ${contextName}`)
    }
    this.persist(file, kc, { currentContext: contextName })
    return this.readFile(file)
  }

  /** Applies partial lists/currentContext and writes the file atomically. */
  private persist(
    file: string,
    kc: KubeConfig,
    patch: {
      contexts?: unknown[]
      clusters?: unknown[]
      users?: unknown[]
      currentContext?: string
    },
  ): void {
    kc.loadFromOptions({
      clusters: (patch.clusters ?? kc.getClusters()) as never,
      users: (patch.users ?? kc.getUsers()) as never,
      contexts: (patch.contexts ?? kc.getContexts()) as never,
      currentContext: patch.currentContext ?? kc.getCurrentContext(),
    })
    const tmp = `${file}.tmp-${process.pid}`
    writeFileSync(tmp, kc.exportConfig(), 'utf8')
    renameSync(tmp, file)
  }
}
```

- [ ] **Step 4:** Run `npx vitest run src/main/k8s/kubeconfig-store.test.ts` — expect PASS.
- [ ] **Step 5:** Run `npm run typecheck:node && npx biome check src/main/k8s/kubeconfig-store.ts src/main/k8s/kubeconfig-store.test.ts`.
- [ ] **Step 6:** Commit — `git add src/main/k8s/kubeconfig-store.ts src/main/k8s/kubeconfig-store.test.ts && git commit -m "feat: kubeconfig store for entry administration (main process)"`

### Task 3: Wire IPC handlers — `src/main/k8s/ipc.ts` + tests

**Files:**

- Modify: `src/main/k8s/ipc.ts`
- Modify: `src/main/k8s/ipc.test.ts`

- [ ] **Step 1:** In `registerK8sIpc`, create `const kubeConfigStore = new KubeConfigStore()` and register:

```ts
handle(IpcChannel.ListKubeConfigFiles, () => kubeConfigStore.listFiles())
handle(IpcChannel.ListKubeConfigEntries, (_e, file: string) => kubeConfigStore.readFile(file))
handle(IpcChannel.SaveKubeConfigEntry, (_e, args: SaveKubeConfigEntryArgs) => {
  assertNotConnectedContext(manager, args)
  const content = kubeConfigStore.saveEntry(args)
  manager.loadKubeConfig()
  send(IpcEvent.KubeConfigChanged, { file: args.file, content } satisfies KubeConfigChangedPayload)
  return content
})
handle(
  IpcChannel.DeleteKubeConfigEntry,
  (_e, args: { file: string; kind: KubeConfigEntryKind; name: string }) => {
    if (args.kind === 'context' && manager.getConnection()?.contextName === args.name) {
      throw new Error(`Context "${args.name}" is currently connected — disconnect first`)
    }
    const content = kubeConfigStore.deleteEntry(args.file, args.kind, args.name)
    manager.loadKubeConfig()
    send(IpcEvent.KubeConfigChanged, { file: args.file, content })
    return content
  },
)
handle(IpcChannel.SetDefaultKubeContext, (_e, args: { file: string; contextName: string }) => {
  const content = kubeConfigStore.setDefault(args.file, args.contextName)
  manager.loadKubeConfig()
  send(IpcEvent.KubeConfigChanged, { file: args.file, content })
  return content
})
```

with helper (same file):

```ts
/** Edit/adding a context that is currently connected is refused. */
function assertNotConnectedContext(manager: K8sClientManager, args: SaveKubeConfigEntryArgs): void {
  if (args.kind === 'context') {
    const connected = manager.getConnection()?.contextName
    const affected = args.name ?? args.context?.name
    if (connected && affected === connected) {
      throw new Error(`Context "${affected}" is currently connected — disconnect first`)
    }
  }
}
```

Import `KubeConfigStore`, and the new types from `@shared/ipc`.

- [ ] **Step 2:** Extend `ipc.test.ts` `fakeManager()` with `loadKubeConfig: vi.fn()` and `getConnection: vi.fn(() => null)`; add tests: each new channel is registered and delegates to a stubbed `KubeConfigStore` (mock `./kubeconfig-store` with `vi.mock`); the connected-context lock throws; `KubeConfigChanged` is sent with `{ file, content }`; `manager.loadKubeConfig()` is called after mutations.
- [ ] **Step 3:** Run `npx vitest run src/main/k8s/ipc.test.ts` — PASS; `npm run typecheck:node`; `npx biome check src/main/k8s/ipc.ts src/main/k8s/ipc.test.ts`.
- [ ] **Step 4:** Commit — `git add src/main/k8s/ipc.ts src/main/k8s/ipc.test.ts && git commit -m "feat: IPC handlers for kubeconfig entry administration"`

### Task 4: Preload API — `src/preload/index.ts`

**Files:**

- Modify: `src/preload/index.ts`
- Test: extend `src/preload/index.test.ts` (follow its existing pattern of asserting exposed methods invoke the right channel)

- [ ] **Step 1:** Add to the `api` object (import the new types from `@shared/ipc`):

```ts
listKubeConfigFiles: (): Promise<string[]> => ipcRenderer.invoke(IpcChannel.ListKubeConfigFiles),
listKubeConfigEntries: (file: string): Promise<KubeConfigFileContent> =>
  ipcRenderer.invoke(IpcChannel.ListKubeConfigEntries, file),
saveKubeConfigEntry: (args: SaveKubeConfigEntryArgs): Promise<KubeConfigFileContent> =>
  ipcRenderer.invoke(IpcChannel.SaveKubeConfigEntry, args),
deleteKubeConfigEntry: (args: { file: string; kind: KubeConfigEntryKind; name: string }): Promise<KubeConfigFileContent> =>
  ipcRenderer.invoke(IpcChannel.DeleteKubeConfigEntry, args),
setDefaultKubeContext: (args: { file: string; contextName: string }): Promise<KubeConfigFileContent> =>
  ipcRenderer.invoke(IpcChannel.SetDefaultKubeContext, args),
onKubeConfigChanged: (cb: (payload: KubeConfigChangedPayload) => void): (() => void) =>
  subscribe(IpcEvent.KubeConfigChanged, cb),
```

(`index.d.ts` picks the types up automatically via `K8sOrganizerApi`.)

- [ ] **Step 2:** Run `npx vitest run src/preload/index.test.ts` and `npm run typecheck` — PASS.
- [ ] **Step 3:** Commit — `git add src/preload && git commit -m "feat: preload API for kubeconfig administration"`

### Task 5: Management dialog — `src/renderer/src/components/KubeConfigDialog.tsx`

**Files:**

- Create: `src/renderer/src/components/KubeConfigDialog.tsx`
- Create: `src/renderer/src/components/KubeConfigDialog.test.tsx`
- Modify: `src/renderer/src/lib/locales/en.ts`, `src/renderer/src/lib/locales/de.ts` (new `kubeconfig.*` keys, see Step 4)

- [ ] **Step 1:** Write component tests (`KubeConfigDialog.test.tsx`, pattern from `SearchFilterInput.test.tsx` / `Toasts.test.tsx`; mock `window.k8sorganizer`): renders the three tabs; lists contexts of the loaded file with a "Default" badge on `currentContext`; disables Edit/Delete for the connected context (`activeContext` prop) and shows the lock hint; "Set as default" calls `setDefaultKubeContext`; delete calls `deleteKubeConfigEntry` after `ConfirmDialog`; save context calls `saveKubeConfigEntry` with `kind: 'context'` and the form values; cluster/user edit opens the YAML editor and saves with `kind` + `yaml`.
- [ ] **Step 2:** Run test — FAIL (component missing).
- [ ] **Step 3:** Implement the dialog. Structure (single file, subcomponents inside):
  - Props: `{ open, onOpenChange, activeContext: string | null }`. Local state: `file` (default first of `listKubeConfigFiles()`), `content: KubeConfigFileContent | null`, `tab`, editor state (`editing: { kind, name?, context? } | { kind: 'cluster'|'user', name?, yaml } | null`).
  - On open / file change / `onKubeConfigChanged` for the current file: load via `listKubeConfigEntries(file)`.
  - Header: `DialogTitle` + file `<select>` (ui/select or native select styled like ContextSelector) + `DialogContent` with wide `className` (e.g. `w-[860px] max-w-[95vw]`).
  - Tabs via `ui/tabs.tsx`: **Contexts** table (Name, Cluster, User, Namespace, Default badge) with row buttons Set as default / Edit / Delete (Edit+Delete `disabled` when `ctx.name === activeContext`, `title` = lock hint); toolbar button "+ Add context". **Clusters** and **Users** lists (name + `server` or auth summary) with Edit/Delete and "+ Add".
  - Context editor: inline card (like the approved mockup) with form grid: Name `Input`, Cluster/User `select` populated from `content.clusters`/`content.users`, Namespace `Input`; Save → `saveKubeConfigEntry({ file, kind: 'context', name: originalName, context })`; errors → `useToastStore.getState().push(err.message, 'error')`; success → toast + reload content.
  - Cluster/User editor: Monaco editor (reuse the setup from `src/renderer/src/lib/monaco.ts`; a minimal `Editor`-based textarea-sized component with `language: 'yaml'`, read from `JSON.stringify(entry, null, 2)` when editing, empty template `name: \nserver: ` / `name: \n` when adding); Save → `saveKubeConfigEntry({ file, kind, name: originalName, yaml })`.
  - Delete: `ConfirmDialog` (existing in `ui/dialog.tsx`) → `deleteKubeConfigEntry({ file, kind, name })`; toast on error (e.g. referenced cluster/user, connected context).
  - After every successful mutation the main process pushes `KubeConfigChanged`; the dialog refreshes `content` when `payload.file === file`. Also refresh the sidebar context list: App listens for `onKubeConfigChanged` and re-calls `listContexts()` (Task 6).
- [ ] **Step 4:** Add locale keys under `kubeconfig:` in both locale files (en + de), e.g. `title`, `targetFile`, `tabs.contexts/clusters/users`, `addContext`, `setDefault`, `edit`, `delete`, `connectedLockHint`, `save`, `cancel`, `deleteConfirm`, `saved`, `deleted`, `defaultSet`, and column headers.
- [ ] **Step 5:** Run `npx vitest run src/renderer/src/components/KubeConfigDialog.test.tsx`, `npm run typecheck:web`, `npx biome check src/renderer` — PASS.
- [ ] **Step 6:** Commit — `git add src/renderer && git commit -m "feat: manage-kubeconfig dialog (contexts/clusters/users)"`

### Task 6: Sidebar entry point + App wiring

**Files:**

- Modify: `src/renderer/src/components/Sidebar.tsx`
- Modify: `src/renderer/src/App.tsx`

- [ ] **Step 1:** In `Sidebar`, next to the `ContextSelector` (wrap both in a flex row), add an icon `Button` (`Settings2` or `Pencil` from lucide-react, `size="icon"`, `variant="ghost"`, `aria-label={t('kubeconfig.title')}`) that sets local state `manageOpen=true` and renders `<KubeConfigDialog open={manageOpen} onOpenChange={setManageOpen} activeContext={connection?.contextName ?? null} />`.
- [ ] **Step 2:** In `App.tsx`, add an effect: `window.k8sorganizer.onKubeConfigChanged(() => { window.k8sorganizer.listContexts().then(setContexts).catch(...) })` so the cluster picker refreshes after edits.
- [ ] **Step 3:** Run `npm run typecheck:web && npx biome check src/renderer && npx vitest run src/renderer` — PASS.
- [ ] **Step 4:** Commit — `git add src/renderer/src/components/Sidebar.tsx src/renderer/src/App.tsx && git commit -m "feat: open kubeconfig management from the sidebar"`

### Task 7: Full verification

- [ ] **Step 1:** `npm run lint && npm run typecheck && npm test` — all green.
- [ ] **Step 2:** `npm run build` — succeeds.
- [ ] **Step 3:** Manual smoke (document result in the PR/commit message): `npm run dev`, open dialog, add/edit/delete a context in a test kubeconfig (`KUBECONFIG=/tmp/test-config npm run dev`), verify `kubectl config get-contexts` reflects the changes and the sidebar updates.
- [ ] **Step 4:** Commit any fixes — `git commit -m "fix: ..."`.

# Design: KubeConfig Management (2026-12-10)

Approved scope: administer kubeconfig entries — contexts, clusters, and users — from the app: set the default (current) context, delete, edit, and add entries. Approved approach: **A — kubeconfig store in the main process** with typed IPC and a dedicated management dialog in the renderer.

Decisions confirmed with the user:

- Entries = contexts **and** clusters **and** users (full kubeconfig administration, including credentials).
- UI = a dedicated "Manage KubeConfig" dialog (not a context menu on sidebar entries).
- The currently connected context is **locked** against edit/delete (hint: disconnect first). Setting another context as default is allowed and only affects the file.
- Target file is **selectable per session** from the resolved `KUBECONFIG` list (fallback `~/.kube/config`).
- Editor style is **hybrid**: contexts as a structured form (name / cluster / user / namespace), clusters and users as YAML (Monaco), because credentials live there.

## Architecture

- **Main process**: `K8sClientManager` gains a kubeconfig-administration part (methods on the manager or a small helper module `kubeconfig-store.ts` in `src/main/k8s/`). Two states are kept separate:
  - the *loaded* config backing the active connection (unchanged behavior), and
  - the *target file* being administered (resolved from `KUBECONFIG`, path-delimited list, or `~/.kube/config`).
- The target file is read with `KubeConfig.loadFromFile(path)` and written via `exportConfig()` (YAML string) or `loadFromOptions()` with edited lists; writes are atomic (temp file + rename). The `yaml` package (already a dependency) is used for parsing/validating YAML payloads from the renderer.
- **Renderer**: talks only through typed IPC channels. The security boundary stays intact (`nodeIntegration: false`, `contextIsolation: true`); the renderer never handles file paths beyond selecting one from the list returned by main.

## IPC contract (new entries in `src/shared/ipc.ts`)

Channels (handle-style, errors via `toReadableError`):

- `k8s:kubeconfig-files` → `string[]` — resolved kubeconfig file list (`KUBECONFIG` entries, fallback `~/.kube/config`).
- `k8s:kubeconfig-list` `(file: string)` → `KubeConfigFileContent` `{ contexts, clusters, users, currentContext }` of the selected file.
- `k8s:kubeconfig-save-entry` `(file, kind: 'context'|'cluster'|'user', name, entry)` — upsert; context as structured fields, cluster/user as a YAML string parsed and validated in main.
- `k8s:kubeconfig-delete-entry` `(file, kind, name)`.
- `k8s:kubeconfig-set-default` `(file, contextName)`.

Event pushed from main to renderer:

- `k8s:kubeconfig-changed` `(file, content)` — after every mutation, so the sidebar / `ContextSelector` refresh.

Payload types in `src/shared/ipc.ts`, preload wrappers in `src/preload/index.ts` (plus `index.d.ts` typing of `window.k8sorganizer`), handlers in `src/main/k8s/ipc.ts`.

## UI

- New dialog **"Manage KubeConfig"**, opened via an icon button next to the cluster picker (`ContextSelector`) in the `Sidebar`.
- Header: title + target-file selector (dropdown of the resolved files) + close.
- Tabs: **Contexts / Clusters / Users**.
  - Contexts tab: table (name, cluster, user, namespace, "Default" badge) with per-row actions **Set as default / Edit / Delete** and a **+ Add context** button. Context editor = form (name, cluster and user as dropdowns populated from the file, namespace input).
  - Clusters / Users tabs: list (name, server or auth-type summary) with **Edit / Delete** opening a Monaco YAML editor for that entry, plus **+ Add** (YAML).
- Every action writes to the target file immediately and reports success/failure via the existing toast system. After a mutation, main also reloads the merged default config (`loadKubeConfig()`), so `ListContexts` and the active connection reflect the change; the pushed `kubeconfig-changed` event carries the edited file's content for the dialog.

## Safety and edge cases

- The currently connected context cannot be edited or deleted while connected (actions disabled with a "disconnect first" hint); `Set as default` on another context is allowed and only changes the file, not the live connection.
- Validation before writing: YAML must parse; required fields present (`name`; a context's `cluster`/`user` must exist in the file); names unique within their list. On delete, warn when a context references the cluster/user being deleted.
- Missing/unreadable file → clear error in the dialog; write errors (permissions) → toast with the message. Deleting the file's current context clears `current-context` in that file (kubectl behaves the same); deleting the *connected* context is blocked as above.
- Empty `KUBECONFIG` → only `~/.kube/config` is offered.

## Testing

- Unit tests for the store against a temp kubeconfig (add/edit/delete/set-default, validation errors, active-context lock), following the style of `src/main/k8s/client.test.ts`; IPC registration tests in `src/main/k8s/ipc.test.ts`; light component test for the dialog (tabs and row actions render).

## Implementation order

1. Store + validation in main, unit tests.
2. IPC channels/event + preload + shared types, IPC tests.
3. Dialog UI (tabs, lists, context form, YAML editor for cluster/user), wire to IPC.
4. Sidebar entry point + locale strings (de/en) + toasts.
5. Ritual after each step: lint, typecheck, tests, build.

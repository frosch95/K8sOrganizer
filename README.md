# k8sorganizer

A modern, Electron-based desktop IDE for administering Kubernetes resources, with a focused desktop experience.

## Stack

- **Electron** — desktop shell (main / preload / renderer process separation)
- **TypeScript** — strict mode throughout
- **React 19 + TanStack Query + Zustand** — renderer UI and state
- **Tailwind CSS v4** — styling
- **@kubernetes/client-node** — typed cluster access with real watch streams
- **electron-vite** — dev server and build
- **Biome** — linting and formatting (single tool, TS-version independent)
- **Vitest** — unit tests

## Project layout

```
src/
├── main/       Electron main process: window lifecycle, k8s client manager, IPC handlers
│   └── k8s/    K8sClientManager (kubeconfig, connect, list, watch, logs)
├── preload/    contextBridge API exposed as window.k8sorganizer
├── renderer/   React app (sidebar, resource table, YAML detail)
└── shared/     IPC channel names and payload types shared by all processes
```

## Development

Uses [pnpm](https://pnpm.io) (pinned via `packageManager` in `package.json`, activated through corepack):

```bash
pnpm install        # postinstall hook downloads the Electron binary automatically
pnpm dev            # start Electron with hot reload
pnpm typecheck      # tsc for main + renderer
pnpm test           # vitest
pnpm lint           # biome check
pnpm format         # biome format
```

### Dependency security

pnpm blocks all dependency install scripts by default. Only the packages listed
with `true` in `allowBuilds` in [pnpm-workspace.yaml](pnpm-workspace.yaml)
(currently `electron`, `esbuild`, `electron-winstaller`) may run build scripts —
anything else fails the install with `ERR_PNPM_IGNORED_BUILDS` instead of running
silently. The strict `node_modules` layout also prevents phantom dependencies.

## Packaging

```bash
pnpm package:win
pnpm package:mac
pnpm package:linux
```

Merged pull requests are released from their merge commit. The release version
advances the latest tag's minor version while `package.json` remains unchanged;
set its version to a newer version in a pull request to choose a new baseline.
The packaged app receives the resolved version during the release build.

## Security model

The renderer has `nodeIntegration: false` and `contextIsolation: true`. All cluster access goes through the typed IPC API in `src/preload/index.ts`.

## Documentation

- [docs/architecture.md](docs/architecture.md) — process model and data flow
- [docs/adr/](docs/adr/) — architecture decision records (why we chose Electron process separation, the k8s client, watch snapshots, kubeconfig auth, state split)
- [CONTEXT.md](CONTEXT.md) — domain glossary

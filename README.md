# k8sorganizer

A modern, Electron-based desktop IDE for administering Kubernetes resources, with a focused desktop experience.

Licensed under the [MIT License](LICENSE).

<img width="1440" height="847" alt="screenshot of pods in dark mode" src="https://github.com/user-attachments/assets/af902082-4bfb-4ef9-8855-01e30bf6314e" />

Screenshot of pod list in dark mode


<img width="1440" height="847" alt="screenshot of cluster analysis in dark mode" src="https://github.com/user-attachments/assets/da80a74e-b86f-4877-af91-79dccacb6472" />

Screenshot of cluster analysis in dark mode

<img width="1440" height="847" alt="screenshot of helm releases in light mode" src="https://github.com/user-attachments/assets/a2afe41a-79e5-471e-b94d-b4a7c8a12e87" />

Screenshot of Helm releases in light mode

<img width="1440" height="847" alt="screenshot of CRD and editor in light mode" src="https://github.com/user-attachments/assets/83f5775b-9bf4-402b-9f0d-d949772ce00f" />

Screenshot of CRD object and editor in light mode

## Stack

- **Electron** — desktop shell (main / preload / renderer process separation)
- **TypeScript** — strict mode throughout
- **React 19 + TanStack Query + Zustand** — renderer UI and state
- **Tailwind CSS v4** — styling
- **@kubernetes/client-node** — typed cluster access with real watch streams
- **electron-vite** — dev server and build
- **electron-updater** — GitHub release checks and in-place updates for packaged apps
- **Biome** — linting and formatting (single tool, TS-version independent)
- **Vitest** — unit tests

## Project layout

```
src/
├── main/       Electron main process: window lifecycle, k8s client manager, updates, IPC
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

### Application updates

Packaged builds check the `frosch95/k8sorganizer` GitHub releases after startup.
An available release opens an in-app dialog where the user can download it,
review progress, and install it. Installation closes the current instance,
applies the update, and starts the updated application again. A manual check is
also available from **Help → Check for Updates...**.

Development builds intentionally do not contact the release feed. Updating
requires the platform-specific artifacts produced by electron-builder:

- Windows: NSIS installer plus update metadata
- macOS: ZIP for updating and DMG for distribution
- Linux: AppImage for updating; the Debian package is distributed separately

GitHub releases must retain the generated update metadata (`latest*.yml`) and
blockmaps alongside their installer artifacts. `electron-updater` uses that
metadata to verify the current version, locate the correct asset, and download
only the required content.

## Security model

The renderer has `nodeIntegration: false` and `contextIsolation: true`. All cluster access goes through the typed IPC API in `src/preload/index.ts`.

## Documentation

- [docs/architecture.md](docs/architecture.md) — process model and data flow
- [docs/adr/](docs/adr/) — architecture decision records (why we chose Electron process separation, the k8s client, watch snapshots, kubeconfig auth, state split)
- [CONTEXT.md](CONTEXT.md) — domain glossary

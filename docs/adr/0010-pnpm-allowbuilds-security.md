# ADR-0010: Dependency install scripts blocked except an explicit allowlist

Status: accepted

pnpm is configured to block all dependency install scripts by default. Only
packages listed with `true` in `allowBuilds` in `pnpm-workspace.yaml`
(currently `esbuild`, `electron-winstaller`) may run build scripts; anything
else fails the install loudly with `ERR_PNPM_IGNORED_BUILDS` instead of
running silently. Known-vulnerable transitive versions are pinned via
`overrides` (e.g. minimatch for GHSA-g3hv-75wg-m249). The strict
`node_modules` layout additionally prevents phantom dependencies.

**Considered options:**

- npm/yarn with default script execution: convenient, but a compromised postinstall script runs with full user permissions during install.
- Manual review of every transitive script: does not scale and is not enforced.

**Consequences:** Adding a dependency that genuinely needs a build script requires a deliberate, reviewable entry in `pnpm-workspace.yaml`. The Electron binary itself is fetched by the allowed packages, so `pnpm install` stays reproducible and auditable.

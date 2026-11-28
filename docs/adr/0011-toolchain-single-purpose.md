# ADR-0011: Single-purpose toolchain: electron-vite, Biome, Vitest, split tsc

Status: accepted

The build/dev toolchain is electron-vite (dev server + bundling for main,
preload, renderer). Linting and formatting are one tool, Biome (`biome check`
/ `biome format`), chosen because it is TypeScript-version independent.
Unit tests run with Vitest (`vitest run`, node environment, `src/**/*.test.ts`).
Typechecking is split into two tsc projects (`tsconfig.node.json` for
main/preload, `tsconfig.web.json` for the renderer) so each side gets the
right lib/DOM settings. Styling is Tailwind CSS v4.

**Considered options:**

- ESLint + Prettier: two tools, two configs, plugin churn with every TypeScript release; Biome covers both in one fast binary.
- Jest: heavier runtime and config for a Vite-based project; Vitest reuses the same transform pipeline.
- One tsconfig for everything: forces DOM libs into the Node side and vice versa, hiding real type errors.

**Consequences:** The "usual ritual" after every change is `pnpm lint && pnpm typecheck && pnpm test && pnpm build`, all fast and deterministic. New contributors need only pnpm (via corepack, pinned in `packageManager`).

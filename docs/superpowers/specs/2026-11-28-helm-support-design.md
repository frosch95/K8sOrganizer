# Design: Helm-Unterstützung (2026-11-28)

Genehmigter Scope: read-only (Releases, Manifest, Values, History, Notes) **plus** install/upgrade/uninstall über die helm-CLI. Entscheidungen siehe `docs/adr/0006-helm-support.md`.

## Architektur

- **Main**: neuer `HelmManager` (`src/main/k8s/helm.ts`).
  - Read: Secrets mit `labelSelector=owner=helm` über CoreV1Api listen; `release`-Feld base64+gzip+JSON dekodieren (Status, Chart, Manifest, Values, History).
  - Mutations: `helm install/upgrade --wait -o json` bzw. `helm uninstall -o json` per `execFile` mit `--kube-context` aus der KubeConfig.
- **IPC** (neu, typisiert in `src/shared/ipc.ts`): `k8s:list-helm-releases`, `k8s:helm-release-detail`, `k8s:helm-install`, `k8s:helm-upgrade`, `k8s:helm-uninstall`, Event `k8s:helm-releases-changed` (Secret-Watch auf `owner=helm`).
- **Renderer**: Sidebar-Gruppe **Helm** → Eintrag **Releases** (eigene Tabelle `HelmReleases.tsx`: Name, Namespace, Revision, Status, Chart, Updated, Age). Detail-Panel mit Tabs **Manifest / Values / History / Notes** und Aktionen **Upgrade / Uninstall**. Dialog für Install/Upgrade: Release-Name, Namespace, Chart-Quelle (Repo-Chart `bitnami/nginx` **oder** lokaler Pfad), optionales Values-YAML im Monaco-Editor.

## Umsetzungs-Reihenfolge (Commits)

1. HelmManager + IPC (read-only: list + detail)
2. Releases-Tabelle + Detail-Tabs in der UI
3. Install/Upgrade/Uninstall + Dialog
4. Watch-Integration (`helm-releases-changed`)

Ritual nach jedem Commit: lint, typecheck, tests, build.

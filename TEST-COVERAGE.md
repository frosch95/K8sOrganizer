# Testabdeckung: Bewertung & fehlende Tests

> Stand: Analyse des Repositories `k8sorganizer` (Electron + React + TypeScript, Vitest).

## Kurzbewertung

Die Testabdeckung ist **gemischt**: Die reine Funktionslogik ist überdurchschnittlich gut getestet,
aber ausgerechnet die **kritischsten, fehleranfälligsten Schichten** sind kaum abgedeckt.

**Gut abgedeckt (solide):**

- Cluster-Analyse: `src/main/k8s/analysis/rules.test.ts` (~1.500 Zeilen) testet alle 8 Regeldateien
  (Pods, Workloads, Networking, Security, Storage, Jobs, Nodes, Events) sehr gründlich, inklusive
  `helpers.ts` (`selectorMatches`, `labelSelectorCovers`, `parseQuantity`, `podConfigReferences`, …).
- Renderer-Pure-Logik: fast alle Dateien unter `src/renderer/src/lib/` haben Tests
  (age, errors, log-lines, settings, split, filter, secret, templates, theme, i18n, configmap,
  palette, command-palette-navigation, cluster-state, analysis-*, bulk, pod-env, list-navigation,
  selection, columns, nav, overview, pod-containers, actions).
- Geteilte Typen/Kanäle: `src/shared/cr.ts`, `src/shared/ipc.ts`.
- Main-Grundbausteine: `api-error`, `coalesce`, `discovery`, `managed-watch`, `paging`,
  `menu-template`, `safe-send`, `helm` (Decode/LabelSelector/Uninstall).

**Schwach abgedeckt / ungetestet:**

- Der zentrale `K8sClientManager` (`src/main/k8s/client.ts`, ~1.570 Zeilen) ist **nur über
  `exec` und `port-forward` getestet**. Der Großteil (Listen/Lesen/Löschen/Patchen, YAML-Apply,
  Namespace-Stats, Logs, RBAC-Fallback, CRD-Discovery, Connect/Disconnect) hat **keinen Test**.
- Die IPC-Schicht (`src/main/k8s/ipc.ts`) ist nur für Exec-Kanäle getestet; alle übrigen
  Handler und der zentrale Fehler-Mapper sind ungetestet.
- **Kein einziger React-Komponenten- oder Hook-Test** (kein `jsdom`, kein
  `@testing-library/react` in den Dev-Dependencies).
- **Keine Coverage-Messung** konfiguriert (`vitest.config.ts` hat kein `coverage`-Feld,
  kein `@vitest/coverage-v8`). „Wie gut ist die Abdeckung?“ lässt sich aktuell nicht quantifizieren.
- Kein End-to-End-Test für den Electron-Startpfad (`main/index.ts`, `preload`).

---

## Todo-Liste: fehlende wichtige Tests (sortiert nach Wichtigkeit)

### 1. Kernfunktionen des `K8sClientManager` (`src/main/k8s/client.ts`)

- [ ] Tests für `fetchList`/`listResources` über alle Ressourcentypen (inkl. `namespaces`/`nodes`/Cluster-Scope vs. Namespaced und `secrets`/`configmaps` als Metadata-Only-Pfad)
- [ ] Tests für `getResource`, `deleteResource`, `patchResource`, `evictPod`
- [ ] Tests für `applyYaml` / `createYaml` (Pfad-Ableitung, managedFields/resourceVersion-Stripping, Existenz-Check bei `createYaml`)
- [ ] Tests für `listNamespaces`, `listNamespaceStats`, `countNamespaceContents` (inkl. RBAC-Skip via `isAccessDenied` und CRD-Einbindung)
- [ ] Tests für `listEvents`, `listTlsSecrets`, `listAllEvents` (Feld-Selektor + Sortierung)
- [ ] Tests für `startLogs`/`stopLogs` (Stream-Abbruch, Fehler-Status, Container/previous-Parameter)
- [ ] Tests für `connect`/`disconnect` (Kontextwechsel stoppt Watches, Port-Forwards bleiben gepinnt, Version-Lookup fällt weich aus)
- [ ] Tests für `listCustom`/`readCustom`/`deleteCustom` (Cluster- vs. Namespaced-Scope über CRD-Discovery)

**Warum wichtig:** Das ist das Herz der Anwendung — der gesamte Cluster-Zugriff läuft über diese
Klasse. Hier liegen die meisten Verzweigungen (RBAC-Fallback, CRD-Discovery, Pagination,
YAML-Apply, Pfad-Konstruktion). Ein Fehler hier betrifft nahezu jede Funktion der App.
**Was es abdeckt:** Vollständige CRUD- und Listen-Pfade inkl. Fehler- und RBAC-Fällen,
ohne einen echten Cluster zu benötigen (Mocks der `@kubernetes/client-node`-APIs bzw. lokale HTTP-Server wie in `exec.test.ts`/`port-forward.test.ts`).

---

### 2. `k8sRequest` als HTTP-Primitiv (`src/main/k8s/http-client.ts`)

- [ ] Test: korrekte URL-/Suchparameter-Konstruktion und `Accept`/`Content-Type`-Header
- [ ] Test: `applyToHTTPSOptions` setzt Auth/CA richtig (Bearer-Token, skipTLSVerify)
- [ ] Test: `throwOnError`-Semantik — `false` liefert `{ status, body }` statt zu werfen (404-Existenzcheck)
- [ ] Test: nicht-2xx → `K8sHttpError` mit `code` und `body` (kompatibel zu `api-error.ts`)
- [ ] Test: Netzwerkfehler / abgebrochene Anfrage werden sauber propagated

**Warum wichtig:** Alles, was über die generierten Clients hinausgeht (Metadata-Only-Listen,
Patch, Evict, Apply, Existenz-Check), läuft durch diese eine Funktion. Ein Fehler in Header- oder
Fehlerbehandlung bricht Schreiboperationen und die „bereits vorhanden?“-Erkennung.
**Was es abdeckt:** Das unterste, gemeinsame I/O-Primitiv — schützt alle darauf aufbauenden
Mutationen und die Fehler-Übersetzung.

---

### 3. Status-/Feld-Rendering (`src/renderer/src/lib/k8s/status.ts` und `fields.ts`)

- [ ] `statusBadge`: jeder Ressourcentyp mit allen Zweigen (Pods nach Phase, Deployments/StatefulSets/ReplicaSets/ReplicationControllers `Ready`/`Progressing`/`Unavailable`, DaemonSets, Jobs inkl. `Complete`/`Failed`/`Active`/`Pending`, Services, PVCs, Nodes, PVs, CSRs, Namespaces, Default `—`)
- [ ] `fields.ts`: `str` (Date/Objekt/leer), `nameOf`, `nsOf`, `tsOf` (Sortierung), `numOf` (`"3/5"` → `3`), `portsOf` (Service- vs. Pod-Container-Ports), `nodeAddresses`

**Warum wichtig:** `statusBadge` bestimmt in **jeder** Tabellenspalte den angezeigten Status/Badge;
eine falsche Zuordnung (z. B. „Ready“ bei nicht fertigem DaemonSet) ist ein direkt sichtbarer,
irreführender UI-Fehler. Beide Dateien sind reine Funktionen und damit billig zu testen.
**Was es abdeckt:** Die Anzeige- und Sortierlogik, die der Nutzer am häufigsten sieht.

---

### 4. IPC-Handler und Fehler-Mapper (`src/main/k8s/ipc.ts`)

- [ ] Test des `handle`-Wrappers: API-Fehler werden zu `toReadableError`-Meldungen, normale Werte passieren unverändert
- [ ] Tests für die noch ungetesteten Kanäle: `ListResources`, `GetResource`, `DeleteResource`, `PatchResource`, `ApplyYaml`, `CreateYaml`, `ListNamespaces`, `Connect`/`Disconnect`, `ListNamespaceStats`, `ListHelmReleases`, Logs-/PortForward-/Watch-/Analysis-Kanäle
- [ ] Test: Watch-`on`-Registrierung (`WatchStart`/`WatchStop`, `HelmWatchStart`/`HelmWatchStop`) und Event-Weiterleitung über `sendToWindow`

**Warum wichtig:** IPC ist die einzige Brücke zwischen Renderer und Main. Ein Tippfehler im Kanal
oder eine vergessene Fehlerübersetzung bricht ein Feature **still** (kein Compile-Fehler, da über
String-Konstanten gebunden). Der zentrale `handle`-Wrapper ist die Fehler-Sicherung der ganzen App.
**Was es abdeckt:** Die komplette Kommandofläche inkl. Fehlerpfad, bisher nur der Exec-Kanal.

---

### 5. Quantity-Parsing im Renderer (`src/renderer/src/lib/k8s/quantity.ts`)

- [ ] `parseQuantity`: milli (`100m`), Binär (`128Mi`/`Gi`/`Pi`), Dezimal (`k`/`M`/`G`/`T`/`P`), Plain (`2`, `1.5`), Leerzeichen, ungültige Suffixe → `null`
- [ ] `formatQuantity`: Ganzzahl, Milli-Umwandlung, Rundung
- [ ] **Refactoring-Hinweis:** diese Funktion dupliziert `parseQuantity` aus `analysis/helpers.ts` (das getestet ist, aber abweicht — z. B. kein Scientific-Notation-Support `1e3`). Vereinheitlichen und einen Test schreiben.

**Warum wichtig:** Quantitäten (CPU/Memory) werden überall sortiert und verglichen. Zwei
divergierende Implementierungen ergeben inkonsistente Werte zwischen Analyse und UI.
**Was es abdeckt:** Einheitliches, korrektes Parsen/Formatieren von Ressourcenmengen.

---

### 6. Ressourcen-Pfad-Abbildung (`src/main/k8s/resource-descriptors.ts`)

- [ ] `resourceTypeToPath`: alle 30+ Ressourcentypen, mit/ohne Namespace, Core vs. `apis/<group>`
- [ ] `NAMESPACED_RESOURCE_TYPES` und `RESOURCE_TYPE_TO_KIND` (Vollständigkeit/Konsistenz zu `RESOURCES`)
- [ ] `kindDescriptor` (case-insensitive Lookup)

**Warum wichtig:** Diese Datei ist die „single source of truth“ für REST-Pfade. Ein falscher Pfad
bricht Listen/Get/Delete/Watch/Apply **eines einzelnen Ressourcentyps** — subtil und erst im
Betrieb sichtbar. Rein statisch und trivial testbar.
**Was es abdeckt:** Korrekte API-Pfade für alle unterstützten Typen.

---

### 7. ConfigMap/Secret-Editor-Validierung (`src/renderer/src/lib/keyvalue.ts`)

- [ ] `dataToEntries` (Objekt → stabile, sortierte Einträge; leere/nicht-Objekt-Eingabe)
- [ ] `entriesToData` (leere Einträge → `undefined`, leere Keys überspringen)
- [ ] `validateEntries`: `emptyKey`, `invalidKey` (Regex `[-._a-zA-Z0-9]+`), `duplicateKey`

**Warum wichtig:** Dies ist die Eingabe-Validierung, bevor Daten an den Cluster geschickt werden.
Fehler hier erzeugen entweder ungültige Keys (API-Reject) oder lassen doppelte Keys durch.
**Was es abdeckt:** Die Sicherheits-/Konsistenz-Garantie des Data-Editors.

---

### 8. CRD-Navigation (`src/renderer/src/lib/crds.ts`)

- [ ] `crdEntriesOf`: korrekte Auflösung der Storage-Version (`versions[].storage` → Fallback erste Version), `group`/`plural`/`kind`/`scope`, Defaults bei fehlenden Feldern

**Warum wichtig:** Die Sidebar listet Custom Resources nur, wenn diese Abbildung stimmt. Eine falsche
Version-/Scope-Wahl zeigt CRs im falschen Kontext oder gar nicht.
**Was es abdeckt:** Die CRD→Menüeintrag-Transformation inkl. Versions-Auswahl.

---

### 9. Zustand-Stores (`src/renderer/src/store/theme.ts`, `toast.ts`, `i18n.ts`)

- [ ] `toast.ts`: `push` fügt Toast mit Variante hinzu, Auto-Dismiss nach `AUTO_DISMISS_MS`, `dismiss` entfernt gezielt (Fake-Timer)
- [ ] `theme.ts`: `toggle` wechselt und persistiert (`persistTheme` + `updateSettings`)
- [ ] `i18n.ts`: `setLocale` persistiert und `useT` bindet das richtige Wörterbuch

**Warum wichtig:** Kleine Zustandslogik mit Seiteneffekten (Persistenz, Timer). `ui.test.ts`
zeigt bereits das Muster; diese drei fehlen nur. Auto-Dismiss ist ohne Fake-Timer kaum manuell prüfbar.
**Was es abdeckt:** Theme-Wechsel, Lokalisierung und Toast-Lebenszyklus.

---

### 10. React-Hooks (`src/renderer/src/lib/hooks/`)

- [ ] `useResourceWatch`, `useHelmWatch` (Start/Stop bei `connection`-Änderung, Query-Cache-Update, Tab-Schließen)
- [ ] `useNamespaces`, `useCrds` (Datenladen/-aktualisieren)
- [ ] `useListCursor`, `useRowSelection`, `usePersistedTableState` (Tastatur-Navigation, Selektion, Persistenz)

**Warum wichtig:** Hier steckt die reaktive Kernlogik (Watch→Cache→UI). Benötigt `jsdom` +
`@testing-library/react` (bzw. `@testing-library/react-hooks`) und ist damit eine größere Einführung.
**Was es abdeckt:** Das reaktive Datenfluss-Verhalten zwischen IPC-Events und UI-State.

---

### 11. React-Komponenten (mittelfristig)

- [ ] Smoke-/Interaktionstests für die wichtigsten Komponenten: `ResourceTable`, `ResourceDetail`,
      `DataEditor`, `YamlEditor`, `CommandPalette`, `ExecTerminal`, `LogViewer`, `PortForwardPanel`,
      `HelmReleases`, `AnalysisPage`, `ContextSelector`, `NamespaceFilterDropdown`
- [ ] Voraussetzung: `jsdom`-Environment + `@testing-library/react` + `@testing-library/user-event` einrichten

**Warum wichtig:** Aktuell gibt es **null** UI-Tests. Rendering-, Interaktions- und
Zustandsfehler (z. B. Auswahl-, Tastatur- oder Formularverhalten) bleiben unentdeckt.
**Was es abdeckt:** Die Nutzeroberfläche als Ganzes — der größte, aber auch aufwändigste Block.

---

### 12. Auto-Updater (`src/main/updater.ts`)

- [ ] Zustandsmaschine: `checking`/`available`/`not-available`/`downloading`/`downloaded`/`error` aus `autoUpdater`-Events → `UpdateStatus`-Payload via `sendToWindow`
- [ ] `CheckForUpdates`: Verhalten wenn `!app.isPackaged`; Fehler beim Check
- [ ] `InstallUpdate` nur im Zustand `downloaded`; `checkForUpdatesOnStartup` nur wenn packaged

**Warum wichtig:** Update-Zustände werden der UI angezeigt und steuern Install-Aktionen; Fehler hier
sind für Endnutzer sehr sichtbar. Erfordert Mock von `electron-updater` und `electron`.
**Was es abdeckt:** Die Update-Flusslogik und ihre Statusmeldungen.

---

### 13. Preload-API-Oberfläche (`src/preload/index.ts`)

- [ ] Jede `api`-Methode ruft den richtigen `IpcChannel` auf und gibt das `ipcRenderer.invoke`-Ergebnis zurück
- [ ] `subscribe` registriert/entfernt Listener korrekt (Unsubscribe-Rückgabewert)

**Warum wichtig:** Die `contextBridge`-API ist die typsichere Vertragsseite des Renderers; ein
falscher Kanalname bricht Features still. Als reiner Mapping-Test billig, aber wertvoll als
Regressionsschutz.
**Was es abdeckt:** Die komplette Kanal-Zuordnung zwischen Renderer-API und Main-Handlern.

---

### 14. Coverage-Messung einführen (Querschnitt)

- [ ] `@vitest/coverage-v8` installieren und in `vitest.config.ts` konfigurieren (`coverage.provider`, `include`, ggf. `thresholds`)
- [ ] Skript `test:coverage` ergänzen und Schwellwerte (z. B. 80 % global, höher für `main/k8s` und `lib`) festlegen
- [ ] Coverage in CI (falls vorhanden) auswerten

**Warum wichtig:** Ohne Messung ist „gut genug“ eine Schätzung. Eine Coverage-Zeile + Schwellwerte
macht Lücken sichtbar und verhindert, dass neue ungetestete Pfade unbemerkt dazukommen.
**Was es abdeckt:** Messbarkeit und kontinuierliche Absicherung aller obigen Punkte.

---

### Niedrige Priorität (bewusst hinten angestellt)

- `src/main/menu.ts` — 12 Zeilen Glue-Code über das bereits getestete `menu-template.ts`.
- `src/main/index.ts` — App-Bootstrap; schwer isolierbar testbar, Wert gering.
- `src/renderer/src/lib/monaco.ts` und `utils.ts` — reine Konfiguration bzw. `cn()`-Wrapper.
- `src/renderer/src/lib/k8s/constants.ts` — String-Konstanten.
- `src/main/k8s/analysis/helpers.ts` — größtenteils indirekt über `rules.test.ts` abgedeckt;
  einzelne Helfer (`timeMs`, `numberOr`, `conditionOf`, `allContainersOf`) könnten direkte
  Randfall-Tests vertragen.

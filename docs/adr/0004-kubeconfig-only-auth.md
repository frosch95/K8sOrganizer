# ADR-0004: Authentication only via kubeconfig contexts

Status: accepted

The app has no login UI of its own. Clusters are discovered from `~/.kube/config` (contexts, credentials, current-context marker) and connecting means switching the current context in a loaded `KubeConfig`. This covers token, client-certificate, OIDC, and exec-plugin credentials because the official client resolves them all.

**Considered options:**

- A custom login flow (server URL + token/cert pasted into a form): more "IDE-like", but duplicates what kubeconfig already standardizes and breaks exec-plugin and OIDC auth.
- Supporting additional kubeconfig files via a picker: deferred — the MVP reads the default location only.

**Consequences:** Users with non-standard setups must point `KUBECONFIG` at their file. Multi-cluster is a first-class concept in the data model (cluster switcher in the sidebar), but only one connection is active at a time in the MVP.

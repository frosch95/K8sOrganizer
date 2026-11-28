# ADR-0008: Pod logs streamed over raw HTTPS, not the client library

Status: accepted

Pod logs are streamed with a raw `https.request` to
`/api/v1/namespaces/<ns>/pods/<pod>/log?follow=true` authenticated via
`kubeconfig.applyToHTTPSOptions` (`startLogs` in `src/main/k8s/client.ts`),
not via a log API of `@kubernetes/client-node`. Chunks are pushed to the
renderer as `k8s:logs-chunk` events keyed by a `streamId`; `k8s:logs-ended`
fires when the stream closes, and every stream is stopped on disconnect.

**Considered options:**

- The client library's log/watch helpers: they wrap the same HTTP call but give less control over follow, per-container selection and clean teardown of multiple concurrent streams.
- `kubectl logs -f` subprocess: ADR-0002 rules out CLI parsing; a raw request keeps the typed-IPC boundary intact.

**Consequences:** Log streaming works for any pod/container combination without extra API surface, and multiple streams can be tracked independently by `streamId` (start/stop per tab). The cost is manual handling of chunked transfer and error statuses, which the stream wrapper encapsulates.

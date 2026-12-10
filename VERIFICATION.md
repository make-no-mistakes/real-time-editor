# Verification results

Verified on 2026-12-10. No optional extensions were implemented.

## Executed checks

| Check | Result |
| --- | --- |
| Strict TypeScript check and Vite production build | Passed |
| Node integration tests | 8 passed |
| Chromium browser tests against local production build | 2 passed |
| Chromium browser tests against public HTTPS Azure deployment | 2 passed |
| GitHub Actions on Ubuntu | Passed |
| Live HTTPS health/homepage | HTTP 200; browser-trusted certificate |
| Live persistence after actual service restart | Passed; same document/text |
| Reproducible, on-disk synchronization benchmark | Passed; all replicas and stored state identical |

Integration coverage includes overlapping concurrent insert/delete, duplicate
updates, two-way offline/online merge, reconnect presence, failed persistence,
invalid/oversized updates, HTTP creation/reopening, delayed ACKs, and recovery
after a separate backend process is forcibly killed.

Browser coverage includes creation/share navigation, two independent contexts,
remote cursor rendering, presence, simultaneous typing, browser offline mode,
reconnection, exact document equality excluding cursor decorations, reload,
mobile layout, dark theme and missing-document errors.

## Findings and fixes

1. **Reconnect presence:** removing remote awareness without clearing its cached
   clock prevented an unchanged online peer from reappearing after reconnect.
   The provider now clears remote awareness metadata on connection reset and
   increments its own awareness clock when resynchronizing. The reconnect test
   asserts that both peers reappear.
2. **Persistence safety:** candidate documents are committed before ACK/broadcast.
   An injected disk error produces a visible error, leaves edits pending, does
   not broadcast them and does not change the stored state.
3. **ACK ordering:** a delayed acknowledgement for sequence N must not clear
   N+1. A real WebSocket harness delays ACKs and verifies this invariant.
4. **Cursor decorations in browser assertions:** remote names are DOM widgets,
   not document text. Browser comparisons now exclude cursor widgets instead
   of incorrectly treating them as content divergence.
5. **Editor line-number alignment:** removed extra gutter padding discovered
   during screenshot inspection.
6. **Windows/Linux deployment portability:** the first shell upload had CRLF
   line endings and failed before installation. Normalized it to LF and added
   `.gitattributes` so future shell-script checkouts use LF.
7. **Environment setup:** Node and Playwright's browser runtime were missing.
   Used checksum-verified Node 24 and installed the matching Chromium runtime;
   reran affected checks successfully.

## Live restart evidence

The live smoke script first created a sample document, waited for its save ACK,
and read its stored text. The application service was then restarted via
systemd, and the same document was reopened and compared exactly.

```text
{"documentId":"39368768-f0d6-4dd0-8dd2-6028404f0df9","persistedTextMatches":true,"checkedAt":"2026-12-10T07:24:14.163Z"}
active
active
700 shared-draft /var/lib/shared-draft
600 shared-draft /var/lib/shared-draft/editor.sqlite
{"documentId":"39368768-f0d6-4dd0-8dd2-6028404f0df9","persistedTextMatches":true,"checkedAt":"2026-12-10T07:24:22.334Z"}
```

The two `active` lines are the application and Caddy service states.
See [deployment instructions](DEPLOYMENT.md) for reproduction.

## Benchmark and honest limits

Three clients, 10,000 initial characters, 20 aggregate insertions/second:
**7.93 ms p95 all-replica convergence** and **8.01 ms p95 persistence ACK**
in the measured laptop loopback run. Full methodology and environment are in
[the benchmark report](BENCHMARK.md). These are not public internet latency or
Azure performance claims.

The build reports a non-fatal bundle-size warning for the combined
React/CodeMirror/Yjs application (approximately 687 kB minified / 214 kB gzip).
The MVP is a single instance without a high-availability or backup guarantee.
Unsaved edits survive connection loss, not an offline tab close/reload.
Document links provide no authenticated privacy. The public demo is deliberately
bounded and must contain only non-sensitive sample data.

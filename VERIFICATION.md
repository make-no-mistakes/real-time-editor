# Verification results

Verified on 2026-12-10. Original MVP results appear first; the completed approved
usability release is recorded below. Deferred extensions remain out of scope.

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

---

## Release 2: complete application regression

Local and live verification on 2026-12-10:

| Check | Result |
| --- | --- |
| Strict TypeScript and production build | Passed |
| Unit/integration tests, including all original tests | 18 passed |
| Complete Chromium suite against local production build | 6 passed |
| Disk-backed benchmark regression | Passed; replicas and persisted state identical |
| Complete Chromium suite against public HTTPS | 6 passed |
| Existing document compatibility before/after update and restart | Passed; original text unchanged |
| New document title/body after live service restart | Passed |
| Pre-update SQLite snapshot | Created with mode 0600; integrity check returned ok |
| GitHub Actions on Ubuntu | Passed |

New checks cover atomic metadata renames (including offline conflicts), legacy
documents, rejected titles, persisted title recovery after process termination,
capped/versioned recent links, search/removal/cross-tab refresh, storage denial
and corruption, valid/empty/Unicode imports, malformed encoding/binary/size
rejection, atomic initial persistence, safe filenames, full offscreen downloads,
pending offline downloads, Find/Replace, selective local Undo/Redo, and mobile
dark-theme search controls.

### Findings addressed during this release

- **Invalid HTTP import content type:** a request with an unparsed text/plain
  body initially returned 201 and created a blank draft. A regression test
  reproduced this (`201 !== 415`). Nonempty imports now require application/json;
  malformed JSON returns 400 and oversized request bodies return 413. Empty
  legacy document-creation requests still work.
- **UTF-8/BOM handling:** strip the file's BOM once during decoding; make shared
  newline normalization idempotent. A test preserves a real leading U+FEFF after
  the initial BOM rather than stripping content repeatedly during validation.
- **Browser test fidelity:** wait until the target line is rendered after a
  virtualized-editor jump, use Enter for newline insertion, and send an actual
  shifted uppercase Z for Ctrl/Cmd+Shift+Z. Download assertions compare exact
  file bytes, and keyboard assertions verify the shared undo history.
- **Privacy and persistence boundaries:** no global document-list or deletion
  endpoint was added. LocalStorage errors remain visible without blocking
  server persistence. Downloading pending text does not clear pending status.

The current bundle is approximately **719 kB minified / 224 kB gzip**; the
non-fatal bundle-size warning remains documented rather than hidden.
Release 2 benchmark p95 is **8.49 ms** convergence / **8.57 ms** persistence ACK
on the development laptop; see [methodology and results](BENCHMARK.md).

### Release 2 live evidence

The original sample was checked before deployment and again after deployment
and restart. A separate sample was created with a title, acknowledged, and read
back after restarting `shared-draft`. No new cloud resources were created.

```text
{"documentId":"39368768-f0d6-4dd0-8dd2-6028404f0df9","title":"Untitled draft","persistedTextMatches":true,"checkedAt":"2026-12-10T07:55:32.959Z"}
pre_deploy_snapshot=/var/backups/shared-draft/20261210T075556Z.sqlite
{"documentId":"348b0980-d91b-482f-b2b6-18b8d9fd6a17","title":"Release 2 persistence","persistedTextMatches":true,"checkedAt":"2026-12-10T07:56:29.198Z"}
active
active
600 root /var/backups/shared-draft/20261210T075556Z.sqlite
{"documentId":"348b0980-d91b-482f-b2b6-18b8d9fd6a17","title":"Release 2 persistence","persistedTextMatches":true,"checkedAt":"2026-12-10T07:56:43.158Z"}
{"documentId":"39368768-f0d6-4dd0-8dd2-6028404f0df9","title":"Untitled draft","persistedTextMatches":true,"checkedAt":"2026-12-10T07:56:43.830Z"}
{"integrity_check":"ok"}
```

Browser inspection after restart showed the shared title, the exact sample body,
one connected participant and **Saved to server**. Both application and Caddy
services remained active.

## Editor navigation follow-up

The editor now has an explicit **Back to home** link next to Copy share link.
It returns to the recent-documents list rather than relying on browser history.
The existing pending-edit leave-page warning remains in effect.

Verified on 2026-12-10: strict build and three focused browser cases passed both
locally and against public HTTPS. Coverage includes home/recent-document
round trips with saved text intact, returning from a missing-document page,
mobile/dark layout without horizontal overflow, and dismissing navigation while
offline without losing pending text. The existing title/body smoke document also
remained unchanged after deployment.

## Import alignment and complete UI validation

Verified on 2026-12-10 in Chromium, locally and on the public HTTPS deployment.

| Observed issue | Fix and regression check |
| --- | --- |
| Native import field sat 27 px below Create on desktop and was 8 px shorter | Styled the real file input as a secondary action in a flex row. Desktop top/height differences are now 0 px; narrow screens stack equal-width, equal-height actions. |
| A supported 32-character collaborator name overflowed 320/390 px screens | Presence badges wrap long names within the available width. |
| Dark helper/card text measured 3.53:1 and toolbar text 4.05:1 | Use the existing readable secondary-text theme token; targeted normal text now passes 4.5:1 in both themes. |
| Light saved-status text measured 3.18:1; footer links measured 4.13:1 light / 4.36:1 dark | Use readable status text with a green indicator, and the theme accent for the footer link. |

Validation:

- Strict build/typecheck and all **18 Node tests** passed.
- All **9 browser tests** passed locally and on the live application.
- Responsive regression covers **32 combinations**: widths 320, 390, 768 and
  1280; light/dark themes; home, editor, recents and missing-document screens.
- Checked maximum-length titles/names, open rename/search panels, invalid-title
  errors, long recent links, empty/corrupt recents and the original editing,
  collaboration, offline, download and navigation flows.
- Keyboard Tab/Enter opens the native file picker with a visible focus ring.
  Both create/import actions remain disabled while the import request is held,
  and the imported text/title appear correctly after completion.
- Targeted text contrast and page-overflow assertions pass. These are focused
  UI checks, not a claim of full accessibility certification or physical-device
  testing across every browser.
- Deployment retained the existing database, took a pre-update snapshot, and
  the existing title/body smoke document still matched after restart.
